import { NextRequest, NextResponse } from 'next/server';
import { cronOk } from '@/lib/auth';
import { checkHealth, healthWatchdog } from '@/lib/health';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// GET /api/health            -> public JSON status (for UptimeRobot / dashboard)
// GET /api/health?watchdog=1 -> (cron) run checks, alert if unhealthy + daily heartbeat  [needs key]
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  if (url.searchParams.get('watchdog')) {
    if (!cronOk(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    const heartbeat = url.searchParams.get('heartbeat') !== '0';
    const h = await healthWatchdog(heartbeat);
    return NextResponse.json(h, { status: h.ok ? 200 : 503 });
  }
  try {
    const h = await checkHealth();
    return NextResponse.json(h, { status: h.ok ? 200 : 503 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 503 });
  }
}
