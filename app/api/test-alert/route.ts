import { NextRequest, NextResponse } from 'next/server';
import { authed, cronOk } from '@/lib/auth';
import { email, seatAlertHtml } from '@/lib/notify/email';
import { tg } from '@/lib/notify/telegram';

export const dynamic = 'force-dynamic';

// GET /api/test-alert?key=CRON_SECRET  (or header x-edit-key) -> sample email + telegram
export async function GET(req: NextRequest) {
  if (!cronOk(req) && !authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const o = { movie: 'The Odyssey (test)', theatre: 'Cineplex Cinemas Fairview Mall', when: 'Sample showtime', seats: 'J5–J8', format: 'UltraAVX', buyUrl: 'https://www.cineplex.com/' };
  const e = await email(`🎟️ Test alert: ${o.movie}`, seatAlertHtml(o));
  const t = await tg(`🎟️ <b>Test alert</b>\n${o.movie}\n${o.theatre}\nSeats: <b>${o.seats}</b>`, o.buyUrl);
  return NextResponse.json({ email: e, telegram: t });
}
