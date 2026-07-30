// Theatres, movies, dates, showtimes. Shapes verified 2026-07-29 (see REPORT.md).
import { cpxGet } from './client';
import type { Movie, Session, Theatre } from '../types';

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
  return out; // relevance order preserved (nearby first)
}

// ---- Bookable movies (for the live movie list on the site) ----
export async function listBookableMovies(): Promise<Movie[]> {
  const r = await cpxGet<any>('/cpx/theatrical/api/v1/movies/bookable?language=en');
  const arr: any[] = Array.isArray(r) ? r : r?.movies || r?.data || [];
  return arr.map((m) => ({ id: m.id, name: m.name, filmUrl: m.filmUrl, mediumPosterImageUrl: m.mediumPosterImageUrl }));
}

// ---- Bookable dates for a film (the "next-week published" signal) ----
export async function bookableDates(filmId: number): Promise<string[]> {
  const r = await cpxGet<string[]>(`/cpx/theatrical/api/v1/dates/bookable?filmId=${filmId}`);
  return (r || []).map((d) => d.slice(0, 10)); // 'YYYY-MM-DD'
}

// ---- Showtimes for movie+theatre+date ----
// date param must be M/D/YYYY
function mdy(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${m}/${d}/${y}`;
}
export async function listSessions(theatreId: number, filmId: number, isoDate: string): Promise<Session[]> {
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
              buyUrl: s.seatMapUrl || s.ticketingRedesignUrl || s.deeplinkUrl || s.ticketingUrl || '',
            });
  return out;
}
