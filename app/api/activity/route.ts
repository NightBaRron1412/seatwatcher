import { NextRequest, NextResponse } from 'next/server';
import { svc } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

// GET /api/activity[?watcherId=]  -> recent poll_log entries (global or per-watcher)
export async function GET(req: NextRequest) {
  const watcherId = new URL(req.url).searchParams.get('watcherId');
  let q = svc().from('poll_log').select('ts,outcome,note,watcher_id').order('ts', { ascending: false }).limit(30);
  if (watcherId) q = q.eq('watcher_id', watcherId);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ recent: data });
}
