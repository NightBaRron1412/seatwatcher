// Seat layout (static) + availability (live) -> normalized SeatMap. Verified 2026-07-29.
import { cpxGet } from './client';
import type { SeatMap } from '../types';

interface RawLayout {
  standardSeats?: RawArea; dboxSeats?: RawArea; balconySeats?: RawArea;
}
// left/top offset an area on the auditorium grid (e.g. the D-BOX row sits between G and I)
interface RawArea { left?: number; top?: number; rows?: { label?: string | null; number?: number; seats?: { id: string; column: number; columnPhysicalNumber?: number; label: string; type: string }[] }[] }
interface RawAvail { seatAvailabilities?: Record<string, string>; isSoldOut?: boolean; isPostShowtime?: boolean }

// "CC1" -> {row:"CC", num:1}; returns null for unlabeled/aisle entries
export function parseSeatLabel(label: string): { row: string; num: number } | null {
  const m = (label || '').match(/^([A-Za-z]+)\s*0*(\d+)$/);
  return m ? { row: m[1].toUpperCase(), num: Number(m[2]) } : null;
}

export function normalize(layout: RawLayout, avail: RawAvail): SeatMap {
  const status = avail.seatAvailabilities || {};
  const rows: Record<string, SeatMap[number]['seats']> = {};
  const rowY: Record<string, number> = {};
  const areas: [RawArea | undefined, string][] = [[layout.standardSeats, 'std'], [layout.dboxSeats, 'dbox'], [layout.balconySeats, 'balcony']];
  let seq = 0; // fallback order when the layout omits row numbers
  for (const [area, kind] of areas) {
    // balcony sits behind the stalls; push it back so depth ordering stays physical
    const top = (area?.top ?? 0) + (kind === 'balcony' ? 1000 : 0);
    const left = area?.left ?? 0;
    for (const r of area?.rows || []) {
      seq++;
      // Group by the LAYOUT's row label (e.g. "A"), not the seat-label prefix — accessibility seats
      // are labeled "AC7"/"AW6" (A-Companion/A-Wheelchair) but belong to row A, not their own row.
      const p0 = parseSeatLabel(r.seats?.[0]?.label || '');
      const rowLabel = (r.label || p0?.row || '').toUpperCase();
      if (!rowLabel || !r.seats?.length) continue;
      const y = top + (r.number ?? seq);
      for (const s of r.seats) {
        const p = parseSeatLabel(s.label);
        const num = p?.num ?? s.columnPhysicalNumber ?? s.column;
        const base = s.type || 'Standard';
        // D-BOX motion seats live in the dboxSeats area but their type reads "Standard"; tag them here
        const type = kind === 'dbox' && base === 'Standard' ? 'D-BOX' : base;
        if (!rows[rowLabel]) { rows[rowLabel] = []; rowY[rowLabel] = y; }
        rows[rowLabel].push({ row: rowLabel, num, col: s.column, x: left + s.column, y, id: s.id, status: status[s.id] || 'Unknown', type });
      }
    }
  }
  return Object.keys(rows)
    .sort((a, b) => rowY[a] - rowY[b])
    .map((rl) => ({ row: rl, seats: rows[rl].sort((a, b) => (a.x ?? a.col) - (b.x ?? b.col)) }));
}

export async function getSeatMap(theatreId: number, showtimeId: number): Promise<SeatMap> {
  const [layout, avail] = await Promise.all([
    cpxGet<RawLayout>(`/ticketing/api/v1/theatre/${theatreId}/showtime/${showtimeId}/seat-layout`),
    cpxGet<RawAvail>(`/ticketing/api/v1/theatre/${theatreId}/showtime/${showtimeId}/seat-availability`),
  ]);
  return normalize(layout, avail);
}
