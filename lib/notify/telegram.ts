// Telegram push. Reuses the pattern from Recipe Box. Fail-soft.
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT = process.env.TELEGRAM_CHAT_ID;

export async function tg(text: string, buyUrl?: string, chatId = CHAT): Promise<boolean> {
  if (!TOKEN || !chatId) return false;
  const body: Record<string, unknown> = {
    chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true,
  };
  if (buyUrl) body.reply_markup = { inline_keyboard: [[{ text: '🎟️ Open seats', url: buyUrl }]] };
  try {
    const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return r.ok;
  } catch {
    return false;
  }
}
