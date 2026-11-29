import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { getSeatMap } from '@/lib/cineplex/seats';
import { matchSeats } from '@/lib/match';
import { svc } from '@/lib/supabase';
import { effectiveRule } from '@/lib/watchers';
import type { SeatRule, Watcher } from '@/lib/types';

export const dynamic = 'force-dynamic';

// POST { theatreId, showtimeId, watcherId? | rule? } -> { map, match? }
// With watcherId the match uses the watch's effective rule (same as the poller, incl. D-BOX format mapping).
export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { theatreId, showtimeId, watcherId, rule } = await req.json().catch(() => ({}));
  if (!theatreId || !showtimeId) return NextResponse.json({ error: 'theatreId, showtimeId required' }, { status: 400 });
  try {
    let r = rule as SeatRule | undefined;
    if (watcherId) {
      const { data: w } = await svc().from('watchers').select('*').eq('id', watcherId).maybeSingle();
      if (w) r = effectiveRule(w as Watcher);
    }
    const map = await getSeatMap(Number(theatreId), Number(showtimeId));
    return NextResponse.json({ map, match: r ? matchSeats(map, r) : undefined });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
