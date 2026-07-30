import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { svc } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const EDITABLE = ['label', 'status', 'target_date', 'target_dates', 'date_range_start', 'date_range_end',
  'weekdays', 'earliest_hour', 'latest_hour', 'format_filter', 'formats_all', 'formats_none', 'notify_on_reopen',
  'rules', 'channels', 'theatre_ids', 'theatre_names', 'movie_title', 'film_id', 'poster_url', 'snooze_until'];

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await params;
  const b = await req.json();
  const patch: Record<string, unknown> = {};
  for (const k of EDITABLE) if (k in b) patch[k] = b[k];
  if (b.status === 'active') patch.next_poll_at = new Date().toISOString(); // resume => poll now
  const { data, error } = await svc().from('watchers').update(patch).eq('id', id).select().single();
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
