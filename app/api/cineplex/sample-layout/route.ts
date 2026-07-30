import { NextRequest, NextResponse } from 'next/server';
import { bookableDates, listSessions } from '@/lib/cineplex/catalog';
import { getSeatMap } from '@/lib/cineplex/seats';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// GET /api/cineplex/sample-layout?theatreId=&filmId=
// Finds a representative bookable session and returns its real auditorium map,
// so the wizard shows ACTUAL rows/seats instead of a generic A–Z grid.
export async function GET(req: NextRequest) {
  const p = new URL(req.url).searchParams;
  const theatreId = Number(p.get('theatreId'));
  const filmId = Number(p.get('filmId'));
  if (!theatreId || !filmId) return NextResponse.json({ error: 'theatreId, filmId required' }, { status: 400 });
  try {
    const dates = await bookableDates(filmId);
    const formats = new Set<string>();
    let picked: { showtimeId: number; when: string; map: unknown; rows: unknown } | null = null;
    for (const date of dates.slice(0, 5)) {
      const sessions = await listSessions(theatreId, filmId, date);
      for (const x of sessions) for (const f of x.experienceTypes) if (f && f !== 'Regular') formats.add(f);
      if (!picked) {
        const bookable = sessions.filter((x) => !x.isInThePast && x.isReservedSeating && x.isEnabledOnline);
        // prefer a D-BOX session so the layout actually contains D-BOX seats to show/select
        const s = bookable.find((x) => x.experienceTypes.some((f) => /d.?box/i.test(f))) || bookable[0];
        if (s) {
          const map = await getSeatMap(theatreId, s.showtimeId);
          const rows = map.map((r) => ({ row: r.row, min: r.seats[0]?.num, max: r.seats[r.seats.length - 1]?.num }));
          picked = { showtimeId: s.showtimeId, when: s.startDateTime, map, rows };
        }
      }
      // keep scanning a bit to collect formats even after a map is picked
      if (picked && formats.size >= 3) break;
    }
    if (!picked) return NextResponse.json({ error: 'no bookable reserved-seating session found', formats: [...formats] }, { status: 404 });
    return NextResponse.json({ ...picked, formats: [...formats] });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
