// Theatres, movies, dates, showtimes. Shapes verified 2026-07-29 (see REPORT.md).
import { cpxGet } from './client';
import { svc } from '../supabase';
import type { Movie, Session, Theatre } from '../types';

// DB-backed short-TTL cache to cut Cineplex request volume (survives serverless cold starts).
async function cacheGet<T>(k: string, ttlSec: number): Promise<T | null> {
  try {
    const { data } = await svc().from('cpx_cache').select('body,fetched_at').eq('k', k).maybeSingle();
    if (data && Date.now() - new Date(data.fetched_at).getTime() < ttlSec * 1000) return data.body as T;
  } catch {}
  return null;
}
async function cacheSet(k: string, body: unknown): Promise<void> {
  try { await svc().from('cpx_cache').upsert({ k, body, fetched_at: new Date().toISOString() }, { onConflict: 'k' }); } catch {}
}

// ---- Theatres (all, for multi-location select) ----
interface RawTheatre {
  theatreId: number; theatreName: string; shortTheatreName: string; theatreUrl: string;
  location?: { address?: string; city?: string };
}
export interface Geo { lat?: number; lon?: number; postalCode?: string; city?: string; region?: string }
// Default location so the "nearby" group centers on the GTA (Fairview Mall), not Montréal.
const DEFAULT_GEO: Geo = {
  lat: Number(process.env.DEFAULT_LAT ?? 43.77563), lon: Number(process.env.DEFAULT_LON ?? -79.345296),
  postalCode: process.env.DEFAULT_POSTAL ?? 'M2J', city: process.env.DEFAULT_CITY ?? 'Toronto', region: 'Ontario',
};

// Returns theatres in relevance order (favourites → nearby-by-distance → others), NOT alphabetized,
// so the closest GTA theatres surface first. Search/filter in the UI handles the long tail.
export async function listTheatres(geo: Geo = DEFAULT_GEO): Promise<Theatre[]> {
  const p = new URLSearchParams({ language: 'en' });
  if (geo.lat != null && geo.lon != null) {
    p.set('latitude', String(geo.lat)); p.set('longitude', String(geo.lon)); p.set('accuracyKm', '25');
  }
  if (geo.postalCode) p.set('postalCode', geo.postalCode);
  if (geo.city) p.set('city', geo.city);
  if (geo.region) { p.set('region', geo.region); p.set('regionCode', 'ON'); p.set('country', 'Canada'); }
  const ck = `theatres:${p.toString()}`;
  const hit = await cacheGet<Theatre[]>(ck, 6 * 3600); // theatre list barely changes
  if (hit) return hit;
  const r = await cpxGet<Record<string, RawTheatre[]>>(`/cpx/theatrical/api/v1/theatres?${p.toString()}`) || {};
  const groups = [r.favouriteTheatres, r.nearbyTheatres, r.otherTheatres].filter(Boolean) as RawTheatre[][];
  const seen = new Set<number>();
  const out: Theatre[] = [];
  for (const g of groups)
    for (const t of g) {
      if (seen.has(t.theatreId)) continue;
      seen.add(t.theatreId);
      out.push({
        theatreId: t.theatreId, theatreName: t.theatreName, shortTheatreName: t.shortTheatreName,
        theatreUrl: t.theatreUrl, city: t.location?.city, address: t.location?.address,
      });
    }
  if (out.length) await cacheSet(ck, out);
  return out; // relevance order preserved (nearby first)
}

// ---- Movies: bookable list + full catalog (announced titles without showtimes yet) ----
interface RawMovie {
  id: number; name: string; filmUrl?: string; mediumPosterImageUrl?: string; largePosterImageUrl?: string;
  releaseDate?: string; runtimeInMinutes?: number; isNowPlaying?: boolean; isComingSoon?: boolean; hasShowtimes?: boolean;
}
const toMovie = (m: RawMovie, availability: Movie['availability']): Movie => ({
  id: m.id, name: m.name, filmUrl: m.filmUrl, mediumPosterImageUrl: m.mediumPosterImageUrl,
  largePosterImageUrl: m.largePosterImageUrl, releaseDate: m.releaseDate?.slice(0, 10), runtimeInMinutes: m.runtimeInMinutes, availability,
});

export async function listBookableMovies(): Promise<Movie[]> {
  const cached = await cacheGet<Movie[]>('movies:v2', 3600); // changes daily-ish
  if (cached) return cached;
  const r = await cpxGet<any>('/cpx/theatrical/api/v1/movies/bookable?language=en');
  const arr: RawMovie[] = Array.isArray(r) ? r : r?.movies || r?.data || [];
  const out = arr.map((m) => toMovie(m, m.isNowPlaying ? 'now_showing' : 'presale'));
  if (out.length) await cacheSet('movies:v2', out);
  return out;
}

// Bookable movies first, then announced (coming soon, no showtimes yet). Titles neither bookable nor
// upcoming are dropped — they're not something you can watch for. Catalog failure degrades to bookable only.
export async function listMovies(): Promise<Movie[]> {
  const bookable = await listBookableMovies();
  let announced = await cacheGet<Movie[]>('movies:announced', 6 * 3600);
  if (!announced) {
    try {
      const r = await cpxGet<{ items?: RawMovie[] }>('/cpx/theatrical/api/v1/movies?language=en');
      const ids = new Set(bookable.map((m) => m.id));
      announced = (r?.items || []).filter((m) => m.isComingSoon && !ids.has(m.id)).map((m) => toMovie(m, 'announced'));
      if (announced.length) await cacheSet('movies:announced', announced);
    } catch { announced = []; }
  }
  return [...bookable, ...announced];
}

// ---- Bookable dates for a film (the "next-week published" signal) ----
export async function bookableDates(filmId: number): Promise<string[]> {
  // short TTL: this is the schedule-release signal, so we still want it fresh-ish
  const ck = `dates:${filmId}`;
  const cached = await cacheGet<string[]>(ck, 300);
  if (cached) return cached;
  const r = await cpxGet<string[]>(`/cpx/theatrical/api/v1/dates/bookable?filmId=${filmId}`);
  const out = (r || []).map((d) => d.slice(0, 10)); // 'YYYY-MM-DD'
  if (out.length) await cacheSet(ck, out);
  return out;
}

// ---- Showtimes for movie+theatre+date ----
// date param must be M/D/YYYY
function mdy(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${m}/${d}/${y}`;
}
const SESSIONS_TTL_SEC = 150; // showtimes change slowly; cache to cut Cineplex load (seat maps stay live)
export async function listSessions(theatreId: number, filmId: number, isoDate: string): Promise<Session[]> {
  const ckey = `st:${theatreId}:${filmId}:${isoDate}`;
  const cached = await cacheGet<Session[]>(ckey, SESSIONS_TTL_SEC);
  if (cached) return mergeSessions(cached);
  const q = `language=en&locationId=${theatreId}&date=${mdy(isoDate)}&filmId=${filmId}`;
  const r = await cpxGet<any[]>(`/cpx/theatrical/api/v1/showtimes?${q}`);
  const out: Session[] = [];
  for (const t of r || [])
    for (const dd of t.dates || [])
      for (const m of dd.movies || [])
        for (const e of m.experiences || [])
          for (const s of e.sessions || [])
            out.push({
              showtimeId: s.vistaSessionId,
              startDateTime: s.showStartDateTime,
              startDateTimeUtc: s.showStartDateTimeUtc || s.showStartDateTime,
              experienceTypes: e.experienceTypes || [],
              seatsRemaining: s.seatsRemaining ?? 0,
              isSoldOut: !!s.isSoldOut,
              isReservedSeating: !!s.isReservedSeating,
              isEnabledOnline: s.isShowtimeEnabledOnline !== false,
              isInThePast: !!s.isInThePast,
              auditorium: s.auditorium,
              // deeplinkUrl opens Cineplex's purchase flow ("Continue ticket purchase"); seatMapUrl is a
              // view-only preview, and the ticketing URLs need a signed-in Cineplex session.
              buyUrl: cineplexUrl(s.deeplinkUrl || s.seatMapUrl),
            });
  const merged = mergeSessions(out);
  await cacheSet(ckey, merged);
  return merged;
}

// Booking links are rendered as hrefs and sent in alerts: only https Cineplex hosts survive.
export function cineplexUrl(u: unknown): string {
  try {
    const x = new URL(String(u || ''));
    return x.protocol === 'https:' && /(^|\.)cineplex\.com$/.test(x.hostname) ? x.toString() : '';
  } catch { return ''; }
}

// Cineplex lists one showtime once per seating area: the same vistaSessionId appears under
// ["UltraAVX","D-BOX",...] (D-BOX area) and ["UltraAVX",...] (standard area). Merge them into one
// session whose tags are the union, so a showtime is processed — and alerted — exactly once.
export function mergeSessions(list: Session[]): Session[] {
  const byId = new Map<number, Session>();
  const stdArea = new Map<number, boolean>(); // does the kept buyUrl come from the standard (non-D-BOX) listing?
  for (const s of list) {
    const prev = byId.get(s.showtimeId);
    if (!prev) { byId.set(s.showtimeId, { ...s, experienceTypes: [...s.experienceTypes] }); stdArea.set(s.showtimeId, !s.experienceTypes.includes('D-BOX')); continue; }
    for (const t of s.experienceTypes) if (!prev.experienceTypes.includes(t)) prev.experienceTypes.push(t);
    // prefer the standard seating area's booking link, so checkout starts with the regular tickets
    if (!stdArea.get(s.showtimeId) && !s.experienceTypes.includes('D-BOX') && s.buyUrl) { prev.buyUrl = s.buyUrl; stdArea.set(s.showtimeId, true); }
  }
  return [...byId.values()];
}
