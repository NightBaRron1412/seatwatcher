// Seat layout (static) + availability (live) -> normalized SeatMap. Verified 2026-07-29.
import { cpxGet } from './client';
import type { SeatMap } from '../types';

interface RawLayout {
  standardSeats?: RawArea; dboxSeats?: RawArea; balconySeats?: RawArea;
}
interface RawArea { rows?: { seats?: { id: string; column: number; label: string; type: string }[] }[] }
interface RawAvail { seatAvailabilities?: Record<string, string>; isSoldOut?: boolean; isPostShowtime?: boolean }

// "CC1" -> {row:"CC", num:1}; returns null for unlabeled/aisle entries
export function parseSeatLabel(label: string): { row: string; num: number } | null {
  const m = /^([A-Za-z]+)\s*0*(\d+)$/.exec(label || '');
  return m ? { row: m[1].toUpperCase(), num: Number(m[2]) } : null;
}

export function normalize(layout: RawLayout, avail: RawAvail): SeatMap {
  const status = avail.seatAvailabilities || {};
  const rows: Record<string, SeatMap[number]['seats']> = {};
  const areas: [RawArea | undefined, string][] = [[layout.standardSeats, 'std'], [layout.dboxSeats, 'dbox'], [layout.balconySeats, 'std']];
  for (const [area, kind] of areas) {
    for (const r of area?.rows || []) {
      for (const s of r.seats || []) {
        const p = parseSeatLabel(s.label);
        if (!p) continue;
        const base = s.type || 'Standard';
        // D-BOX motion seats live in the dboxSeats area but their type reads "Standard"; tag them here
        const type = kind === 'dbox' && base === 'Standard' ? 'D-BOX' : base;
        (rows[p.row] ||= []).push({ row: p.row, num: p.num, col: s.column, id: s.id, status: status[s.id] || 'Unknown', type });
      }
    }
  }
  return Object.values(rows).map((seats) => ({
    row: seats[0].row,
    seats: seats.sort((a, b) => a.col - b.col),
  }));
}

export async function getSeatMap(theatreId: number, showtimeId: number): Promise<SeatMap> {
  const [layout, avail] = await Promise.all([
    cpxGet<RawLayout>(`/ticketing/api/v1/theatre/${theatreId}/showtime/${showtimeId}/seat-layout`),
    cpxGet<RawAvail>(`/ticketing/api/v1/theatre/${theatreId}/showtime/${showtimeId}/seat-availability`),
  ]);
  return normalize(layout, avail);
}
