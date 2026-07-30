// Seat layout (static) + availability (live) -> normalized SeatMap. Verified 2026-07-29.
import { cpxGet } from './client';
import type { SeatMap } from '../types';

interface RawLayout {
  standardSeats?: RawArea; dboxSeats?: RawArea; balconySeats?: RawArea;
}
interface RawArea { rows?: { label?: string | null; number?: number; seats?: { id: string; column: number; columnPhysicalNumber?: number; label: string; type: string }[] }[] }
interface RawAvail { seatAvailabilities?: Record<string, string>; isSoldOut?: boolean; isPostShowtime?: boolean }

// "CC1" -> {row:"CC", num:1}; returns null for unlabeled/aisle entries
export function parseSeatLabel(label: string): { row: string; num: number } | null {
  const m = (label || '').match(/^([A-Za-z]+)\s*0*(\d+)$/);
  return m ? { row: m[1].toUpperCase(), num: Number(m[2]) } : null;
}

export function normalize(layout: RawLayout, avail: RawAvail): SeatMap {
  const status = avail.seatAvailabilities || {};
  const rows: Record<string, SeatMap[number]['seats']> = {};
  const areas: [RawArea | undefined, string][] = [[layout.standardSeats, 'std'], [layout.dboxSeats, 'dbox'], [layout.balconySeats, 'std']];
  const order: string[] = []; // preserve layout row order
  for (const [area, kind] of areas) {
    for (const r of area?.rows || []) {
      // Group by the LAYOUT's row label (e.g. "A"), not the seat-label prefix — accessibility seats
      // are labeled "AC7"/"AW6" (A-Companion/A-Wheelchair) but belong to row A, not their own row.
      const p0 = parseSeatLabel(r.seats?.[0]?.label || '');
      const rowLabel = (r.label || p0?.row || '').toUpperCase();
      if (!rowLabel) continue;
      for (const s of r.seats || []) {
        const p = parseSeatLabel(s.label);
        const num = p?.num ?? s.columnPhysicalNumber ?? s.column;
        const base = s.type || 'Standard';
        // D-BOX motion seats live in the dboxSeats area but their type reads "Standard"; tag them here
        const type = kind === 'dbox' && base === 'Standard' ? 'D-BOX' : base;
        if (!rows[rowLabel]) { rows[rowLabel] = []; order.push(rowLabel); }
        rows[rowLabel].push({ row: rowLabel, num, col: s.column, id: s.id, status: status[s.id] || 'Unknown', type });
      }
    }
  }
  return order.map((rl) => ({ row: rl, seats: rows[rl].sort((a, b) => a.col - b.col) }));
}

export async function getSeatMap(theatreId: number, showtimeId: number): Promise<SeatMap> {
  const [layout, avail] = await Promise.all([
    cpxGet<RawLayout>(`/ticketing/api/v1/theatre/${theatreId}/showtime/${showtimeId}/seat-layout`),
    cpxGet<RawAvail>(`/ticketing/api/v1/theatre/${theatreId}/showtime/${showtimeId}/seat-availability`),
  ]);
  return normalize(layout, avail);
}
