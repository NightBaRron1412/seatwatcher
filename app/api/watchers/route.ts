import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { svc } from '@/lib/supabase';
import { parseWatch } from '@/lib/watch-input';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const { data, error } = await svc().from('watchers').select('*').order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  let row: Record<string, unknown>;
  try { row = parseWatch(await req.json()); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
  const { data, error } = await svc().from('watchers')
    .insert({ ...row, status: 'active', next_poll_at: new Date().toISOString() }).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}
