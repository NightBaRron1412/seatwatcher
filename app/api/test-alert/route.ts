import { NextRequest, NextResponse } from 'next/server';
import { authed, cronOk } from '@/lib/auth';
import { email, seatAlertHtml } from '@/lib/notify/email';
import { tg } from '@/lib/notify/telegram';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// GET /api/test-alert?key=CRON_SECRET  (or header x-edit-key) -> sample email + telegram
export async function GET(req: NextRequest) {
  if (!cronOk(req) && !authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const o = { movie: 'The Odyssey (test)', theatre: 'Cineplex Cinemas Fairview Mall', when: 'Sample showtime', seats: 'J5–J8', format: 'UltraAVX', buyUrl: 'https://www.cineplex.com/' };
  // run both channels in parallel to stay well under the function timeout
  const [e, t] = await Promise.all([
    email(`🎟️ Test alert: ${o.movie}`, seatAlertHtml(o)),
    tg(`🎟️ <b>Test alert</b>\n${o.movie}\n${o.theatre}\nSeats: <b>${o.seats}</b>`, o.buyUrl),
  ]);
  const configured = { email: !!process.env.ALERT_EMAIL_TO, telegram: !!process.env.TELEGRAM_CHAT_ID };
  return NextResponse.json({ email: e, telegram: t, configured });
}
