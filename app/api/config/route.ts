import { NextRequest, NextResponse } from 'next/server';
import { authed } from '@/lib/auth';
import { getConfig, setConfig, type QuietHours } from '@/lib/config';

export const dynamic = 'force-dynamic';

// GET -> current global settings (quiet hours). Public so the dashboard can show them.
export async function GET() {
  const quietHours = await getConfig<QuietHours | null>('quiet', null);
  return NextResponse.json({ quietHours });
}

// PATCH { quietHours: {start,end} | null } -> update (edit-key)
export async function PATCH(req: NextRequest) {
  if (!authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if ('quietHours' in b) {
    const q = b.quietHours;
    const valid = q === null || (typeof q?.start === 'number' && typeof q?.end === 'number' && q.start !== q.end);
    if (!valid) return NextResponse.json({ error: 'quietHours must be {start,end} with start!=end, or null' }, { status: 400 });
    await setConfig('quiet', q);
  }
  const quietHours = await getConfig<QuietHours | null>('quiet', null);
  return NextResponse.json({ quietHours });
}
