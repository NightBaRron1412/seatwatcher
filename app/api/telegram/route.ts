import { NextRequest, NextResponse } from 'next/server';
import { tg } from '@/lib/notify/telegram';
import { svc } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

// Telegram webhook: /start echoes chat id; /list shows watchers; /pause_all, /resume_all.
export async function POST(req: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && req.headers.get('x-telegram-bot-api-secret-token') !== secret)
    return NextResponse.json({ ok: true }); // ignore spoofed
  const allowed = process.env.TELEGRAM_CHAT_ID;
  const u = await req.json().catch(() => ({}));
  const msg = u.message || u.edited_message;
  const chatId = msg?.chat?.id ? String(msg.chat.id) : null;
  const text = (msg?.text || '').trim();
  if (!chatId) return NextResponse.json({ ok: true });

  if (text.startsWith('/start')) {
    await tg(`👋 SeatWatcher connected.\nYour chat id: <code>${chatId}</code>\nSet this as TELEGRAM_CHAT_ID.`, undefined, chatId);
    return NextResponse.json({ ok: true });
  }
  if (allowed && chatId !== allowed) return NextResponse.json({ ok: true });

  if (text.startsWith('/list')) {
    const { data } = await svc().from('watchers').select('label,status,movie_title').order('created_at', { ascending: false });
    const lines = (data || []).map((w) => `• <b>${w.movie_title}</b> — ${w.status}`).join('\n') || 'No watchers.';
    await tg(lines, undefined, chatId);
  } else if (text.startsWith('/pause_all')) {
    await svc().from('watchers').update({ status: 'paused' }).in('status', ['active', 'waiting_schedule']);
    await tg('⏸️ All watchers paused.', undefined, chatId);
  } else if (text.startsWith('/resume_all')) {
    await svc().from('watchers').update({ status: 'active', next_poll_at: new Date().toISOString() }).eq('status', 'paused');
    await tg('▶️ All watchers resumed.', undefined, chatId);
  }
  return NextResponse.json({ ok: true });
}
