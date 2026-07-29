// Theatres, movies, dates, showtimes. Shapes verified 2026-07-29 (see REPORT.md).
import { cpxGet } from './client';
import type { Movie, Session, Theatre } from '../types';

// ---- Theatres (all, for multi-location select) ----
interface RawTheatre {
  theatreId: number; theatreName: string; shortTheatreName: string; theatreUrl: string;
  location?: { address?: string; city?: string };
}
export async function listTheatres(): Promise<Theatre[]> {
  const r = await cpxGet<Record<string, RawTheatre[]>>('/cpx/theatrical/api/v1/theatres?language=en');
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
  return out.sort((a, b) => a.theatreName.localeCompare(b.theatreName));
}

// ---- Bookable movies (for the live movie list on the site) ----
export async function listBookableMovies(): Promise<Movie[]> {
  const r = await cpxGet<any>('/cpx/theatrical/api/v1/movies/bookable?language=en');
  const arr: any[] = Array.isArray(r) ? r : r.movies || r.data || [];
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
