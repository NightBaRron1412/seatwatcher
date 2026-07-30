import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { getSeatMap } from '@/lib/cineplex/seats';
import { matchSeats } from '@/lib/match';
import type { SeatRule } from '@/lib/types';

export const dynamic = 'force-dynamic';

// POST { theatreId, showtimeId, rule? } -> { map, match? }
export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { theatreId, showtimeId, rule } = await req.json().catch(() => ({}));
  if (!theatreId || !showtimeId) return NextResponse.json({ error: 'theatreId, showtimeId required' }, { status: 400 });
  try {
    const map = await getSeatMap(Number(theatreId), Number(showtimeId));
    const match = rule ? matchSeats(map, rule as SeatRule) : undefined;
    return NextResponse.json({ map, match });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
