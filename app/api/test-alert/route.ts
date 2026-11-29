import { NextRequest, NextResponse } from 'next/server';
import { authed, cronOk } from '@/lib/auth';
import { email } from '@/lib/notify/email';
import { tg } from '@/lib/notify/telegram';
import { matchEmail, matchSubject, matchTelegram, type AlertItem } from '@/lib/notify/alerts';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// GET /api/test-alert (x-edit-key or Bearer CRON_SECRET) -> one clearly-labelled sample alert on each channel
export async function GET(req: NextRequest) {
  if (!cronOk(req) && !authed(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const a: AlertItem = {
    movie: 'Test alert — SeatWatcher', theatre: 'Sample theatre', day: 'Fri, Dec 18', time: '7:10 PM',
    format: 'UltraAVX · Dolby Atmos', auditorium: 'Auditorium 7', seats: 'K11–K12', moreSeats: 4, tier: 'ideal',
    reason: 'This is a sample. Real alerts explain why the seats match your watch.',
    buyUrl: 'https://www.cineplex.com/', verifiedAt: new Date().toISOString(),
  };
  const [e, t] = await Promise.all([email(`[Test] ${matchSubject(a)}`, matchEmail(a)), tg(matchTelegram(a), a.buyUrl)]);
  const configured = { email: !!process.env.ALERT_EMAIL_TO, telegram: !!process.env.TELEGRAM_CHAT_ID };
  return NextResponse.json({ email: e, telegram: t, configured });
}
