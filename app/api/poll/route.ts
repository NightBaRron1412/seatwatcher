import { NextRequest, NextResponse } from 'next/server';
import { cronOk } from '@/lib/auth';
import { runDueWatchers } from '@/lib/watchers';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!cronOk(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const r = await runDueWatchers();
    return NextResponse.json({ ok: true, ...r, at: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 503 });
  }
}
