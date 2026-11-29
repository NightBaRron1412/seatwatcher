import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { sigPick, sigSeats, sigTier } from '@/lib/match';
import { svc } from '@/lib/supabase';
import { cineplexUrl } from '@/lib/cineplex/catalog';

export const dynamic = 'force-dynamic';

// GET /api/matches -> every upcoming showtime whose last seat check matched, newest evidence first.
// `checkedAt` is when the seat map was last read; the UI shows it so a stale match never looks live.
export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const db = svc();
  const { data, error } = await db.from('showtimes_seen')
    .select('watcher_id,showtime_id,theatre_id,starts_at,format,last_signature,seats_remaining,buy_url,updated_at,notified_at')
    .neq('last_signature', '').gte('starts_at', new Date().toISOString()).order('starts_at', { ascending: true }).limit(200);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json((data || []).map((r) => ({
    watcherId: r.watcher_id, showtimeId: r.showtime_id, theatreId: r.theatre_id, startsAt: r.starts_at,
    format: r.format, seats: sigSeats(r.last_signature), pick: sigPick(r.last_signature), tier: sigTier(r.last_signature),
    seatsRemaining: r.seats_remaining, buyUrl: cineplexUrl(r.buy_url), checkedAt: r.updated_at, notifiedAt: r.notified_at,
  })));
}
