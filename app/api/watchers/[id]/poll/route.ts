import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { svc } from '@/lib/supabase';
import { pollWatcher } from '@/lib/watchers';
import type { Watcher } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// POST /api/watchers/[id]/poll -> run this watcher once now (manual "check now")
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await params;
  const db = svc();
  const { data: w } = await db.from('watchers').select('*').eq('id', id).maybeSingle();
  if (!w) return NextResponse.json({ error: 'not found' }, { status: 404 });
  try {
    const r = await pollWatcher(w as Watcher);
    await db.from('watchers').update({
      next_poll_at: new Date(Date.now() + r.interval * 1000).toISOString(), poll_interval_sec: r.interval,
    }).eq('id', id);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
