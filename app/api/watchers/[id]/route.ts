import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { svc } from '@/lib/supabase';
import { parseWatch } from '@/lib/watch-input';

export const dynamic = 'force-dynamic';

const FILTERS = ['rules', 'film_id', 'theatre_ids', 'formats_all', 'formats_none', 'format_filter', 'target_dates', 'target_date',
  'date_range_start', 'date_range_end', 'weekdays', 'earliest_hour', 'latest_hour', 'notify_on_reopen'];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await params;
  let patch: Record<string, unknown>;
  try { patch = parseWatch(await req.json(), true); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
  const db = svc();
  // Changing what's watched starts the watch over: forget tracked showings and the "already checked"
  // marker, so the next check re-records the list silently instead of announcing every showing that
  // newly fits the edited filters as a "new screening". Current matches alert again under the new rules.
  if (FILTERS.some((k) => k in patch)) {
    await db.from('showtimes_seen').delete().eq('watcher_id', id);
    await db.from('poll_log').delete().eq('watcher_id', id).eq('outcome', 'polled');
  }
  if (patch.status === 'active' || FILTERS.some((k) => k in patch)) patch.next_poll_at = new Date().toISOString();
  const { data, error } = await db.from('watchers').update(patch).eq('id', id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await params;
  const { error } = await svc().from('watchers').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
