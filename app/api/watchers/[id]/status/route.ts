import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { getSeatMap } from '@/lib/cineplex/seats';
import { matchSeats } from '@/lib/match';
import { svc } from '@/lib/supabase';
import type { SeatRule, Watcher } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// GET /api/watchers/[id]/status[?live=1]
// Returns tracked showtimes (from DB) + optionally a live seat-map preview of the
// soonest bookable tracked session (one fetch, bounded cost).
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await params;
  const db = svc();
  const { data: w } = await db.from('watchers').select('*').eq('id', id).maybeSingle();
  if (!w) return NextResponse.json({ error: 'not found' }, { status: 404 });
  const watcher = w as Watcher;

  const { data: seen } = await db.from('showtimes_seen').select('*')
    .eq('watcher_id', id).gte('starts_at', new Date().toISOString()).order('starts_at', { ascending: true });
  const rows = seen || [];

  const { data: lastLog } = await db.from('poll_log').select('ts').eq('watcher_id', id).eq('outcome', 'polled')
    .order('ts', { ascending: false }).limit(1).maybeSingle();
  const meta = { lastCheckedAt: lastLog?.ts ?? null, nextPollAt: watcher.next_poll_at, pollIntervalSec: watcher.poll_interval_sec, status: watcher.status };

  let preview: { showtimeId: number; theatreId: number; map: unknown; match: unknown } | null = null;
  if (new URL(req.url).searchParams.get('live')) {
    const best = rows.find((r) => (r.seats_remaining ?? 0) > 0) || rows[0];
    if (best) {
      try {
        const map = await getSeatMap(best.theatre_id, best.showtime_id);
        preview = { showtimeId: best.showtime_id, theatreId: best.theatre_id, map, match: matchSeats(map as never, watcher.rules as SeatRule) };
      } catch { /* leave preview null on adapter failure */ }
    }
  }
  return NextResponse.json({ tracked: rows, preview, meta });
}
