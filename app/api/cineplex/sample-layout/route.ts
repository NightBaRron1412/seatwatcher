import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { bookableDates, listSessions } from '@/lib/cineplex/catalog';
import { getSeatMap } from '@/lib/cineplex/seats';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// GET /api/cineplex/sample-layout?theatreId=&filmId=[&formats=A,B][&exclude=X]
// Returns a representative seat map for the sessions the watcher will actually watch
// (filtered by the same format include/exclude), plus all formats available for the picker.
export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const p = new URL(req.url).searchParams;
  const theatreId = Number(p.get('theatreId'));
  const filmId = Number(p.get('filmId'));
  if (!theatreId || !filmId) return NextResponse.json({ error: 'theatreId, filmId required' }, { status: 400 });
  const inc = (p.get('formats') || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const exc = (p.get('exclude') || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const ok = (types: string[]) => {
    const t = types.map((x) => x.toLowerCase());
    // exact tags, same rule as the poller (D-BOX is a seat area, so it never excludes a showing)
    if (inc.length && !inc.every((f) => t.includes(f))) return false;
    if (exc.length && t.some((x) => x !== 'd-box' && exc.includes(x))) return false;
    return true;
  };

  try {
    const dates = await bookableDates(filmId);
    const formats = new Set<string>();
    let sessionsSeen = 0;
    let picked: { showtimeId: number; when: string; map: unknown; rows: unknown } | null = null;
    for (const date of dates.slice(0, 6)) {
      let sessions;
      try { sessions = await listSessions(theatreId, filmId, date); } catch { continue; }
      sessionsSeen += sessions.length;
      for (const x of sessions) for (const f of x.experienceTypes) if (f && f !== 'Regular') formats.add(f);
      if (!picked) {
        const bookable = sessions.filter((x) => !x.isInThePast && x.isReservedSeating && x.isEnabledOnline);
        // pick a session matching the chosen format so the map reflects the real auditorium; else any bookable
        const s = bookable.find((x) => ok(x.experienceTypes)) || (inc.length ? undefined : bookable[0]);
        if (s) {
          try {
            const map = await getSeatMap(theatreId, s.showtimeId);
            const rows = map.map((r) => ({ row: r.row, min: r.seats[0]?.num, max: r.seats[r.seats.length - 1]?.num }));
            picked = { showtimeId: s.showtimeId, when: s.startDateTime, map, rows };
          } catch { /* try next date */ }
        }
      }
      if (picked && formats.size >= 3) break;
    }
    // 200 with map:null = "no showing of this format yet" (honest), distinct from a provider failure (502)
    if (!picked) return NextResponse.json({ map: null, rows: [], formats: [...formats], dates, sessionsSeen });
    return NextResponse.json({ ...picked, formats: [...formats], dates, sessionsSeen });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
