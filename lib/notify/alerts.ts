// Alert content for every consumer notification. One place builds both the email and the
// Telegram version so they never drift. All provider strings are escaped.
import type { MatchTier } from '../types';

export interface AlertItem {
  movie: string;
  posterUrl?: string | null;
  theatre: string;
  day: string;          // "Fri, Dec 18"
  time: string;         // "7:10 PM"
  format: string;       // "UltraAVX · Dolby Atmos · Laser Projection"
  auditorium?: string;
  seats: string;        // the recommended group, e.g. "K11–K12"
  moreSeats: number;    // other matching seats beyond the recommended group
  tier: MatchTier;
  reason: string;
  buyUrl: string;
  verifiedAt: string;   // ISO instant the seat map was read
}

const TIER_LABEL: Record<MatchTier, string> = { ideal: 'Ideal seats', great: 'Great seats', acceptable: 'Seats that fit your rules' };
export const tierLabel = (t: MatchTier) => TIER_LABEL[t];

export function esc(s: string | number | null | undefined): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
const safeUrl = (u: string) => (/^https:\/\//.test(u) ? u : 'https://www.cineplex.com/');
const clock = (iso: string) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Toronto' }).format(new Date(iso));

const PRICE_NOTE = 'Price shown at checkout';
const HOLD_NOTE = 'SeatWatcher doesn’t hold seats. They can sell before you check out.';

// ---------- single match ----------
export function matchSubject(a: AlertItem): string {
  return `${a.seats} · ${a.movie} · ${a.day} ${a.time}`;
}

export function matchTelegram(a: AlertItem): string {
  return [
    `<b>${esc(tierLabel(a.tier))} — ${esc(a.movie)}</b>`,
    esc(a.reason),
    '',
    `<b>${esc(a.seats)}</b>${a.moreSeats ? ` (+${a.moreSeats} more matching)` : ''}`,
    `${esc(a.day)} · <b>${esc(a.time)}</b>`,
    `${esc(a.theatre)}${a.auditorium ? ` · ${esc(a.auditorium)}` : ''}`,
    esc(a.format),
    '',
    `${PRICE_NOTE}. Seen available at ${esc(clock(a.verifiedAt))}. Not held.`,
  ].join('\n');
}

const wrap = (inner: string) => `<!doctype html><html><body style="margin:0;padding:0;background:#0d0d0e">
<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px 16px;color:#f2efe9">
${inner}
<p style="font-size:12px;line-height:1.5;color:#8a857d;margin:24px 4px 0">${HOLD_NOTE} You’re receiving this because you set up a SeatWatcher watch.</p>
</div></body></html>`;

const row = (k: string, v: string) =>
  `<tr><td style="padding:7px 0;color:#8a857d;font-size:13px;width:92px;vertical-align:top">${k}</td><td style="padding:7px 0;font-size:15px;color:#f2efe9">${v}</td></tr>`;

const button = (url: string, label: string) =>
  `<a href="${esc(safeUrl(url))}" style="display:block;text-align:center;background:#f0b44c;color:#17130c;text-decoration:none;padding:15px 18px;border-radius:8px;font-weight:600;font-size:16px">${label}</a>`;

export function matchEmail(a: AlertItem): string {
  const poster = a.posterUrl
    ? `<td style="width:84px;padding-right:16px;vertical-align:top"><img src="${esc(safeUrl(a.posterUrl))}" width="84" alt="" style="display:block;border-radius:4px;width:84px"></td>`
    : '';
  return wrap(`
<div style="background:#161617;border:1px solid #2a2a2c;border-radius:12px;padding:20px">
  <table role="presentation" style="width:100%;border-collapse:collapse"><tr>${poster}
    <td style="vertical-align:top">
      <div style="font-size:12px;color:#f0b44c;font-weight:600">${esc(tierLabel(a.tier))}</div>
      <div style="font-size:22px;line-height:1.2;font-weight:600;margin-top:6px">${esc(a.movie)}</div>
      <div style="font-size:14px;color:#bdb7ad;margin-top:6px">${esc(a.reason)}</div>
    </td></tr></table>
  <div style="margin:20px 0 6px;padding:16px;border-radius:8px;background:#0d0d0e;text-align:center">
    <div style="font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:28px;font-weight:600">${esc(a.seats)}</div>
    ${a.moreSeats ? `<div style="font-size:13px;color:#8a857d;margin-top:4px">+${a.moreSeats} more matching seat${a.moreSeats === 1 ? '' : 's'} in this showing</div>` : ''}
  </div>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin:8px 0 18px">
    ${row('Date', `<b>${esc(a.day)}</b>`)}
    ${row('Showtime', `<b>${esc(a.time)}</b>`)}
    ${row('Theatre', esc(a.theatre) + (a.auditorium ? ` <span style="color:#8a857d">· ${esc(a.auditorium)}</span>` : ''))}
    ${row('Format', esc(a.format))}
    ${row('Price', `<span style="color:#bdb7ad">${PRICE_NOTE}</span>`)}
    ${row('Checked', `Available at ${esc(clock(a.verifiedAt))}`)}
  </table>
  ${button(a.buyUrl, 'Choose these seats on Cineplex')}
</div>`);
}

// ---------- several showtimes at once ----------
const TIER_ORDER: Record<MatchTier, number> = { ideal: 0, great: 1, acceptable: 2 };
export function sortItems(items: AlertItem[]): AlertItem[] {
  return items.slice().sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]); // stable: keeps soonest-first within a tier
}

export function digestSubject(movie: string, n: number): string {
  return `${n} showtimes have your seats · ${movie}`;
}

export function digestTelegram(movie: string, items: AlertItem[], appUrl: string): string {
  const list = sortItems(items);
  const lines = list.slice(0, 8).map((a) =>
    `• <b>${esc(a.day)} ${esc(a.time)}</b> · ${esc(a.seats)} · ${esc(tierLabel(a.tier).replace(' seats', '').replace('Seats that fit your rules', 'fits'))}\n  <a href="${esc(safeUrl(a.buyUrl))}">Choose seats</a> · ${esc(a.theatre)}`);
  if (list.length > 8) lines.push(`…and ${list.length - 8} more in <a href="${esc(appUrl)}">SeatWatcher</a>`);
  return `<b>${list.length} showtimes have your seats — ${esc(movie)}</b>\n\n${lines.join('\n')}\n\n${PRICE_NOTE}. Not held.`;
}

export function digestEmail(movie: string, items: AlertItem[], appUrl: string): string {
  const list = sortItems(items);
  const shown = list.slice(0, 15);
  const rows = shown.map((a) => `
  <tr><td style="padding:14px 0;border-top:1px solid #2a2a2c">
    <div style="font-size:15px"><b>${esc(a.day)} · ${esc(a.time)}</b> <span style="color:#8a857d">· ${esc(a.theatre)}</span></div>
    <div style="font-size:13px;color:#bdb7ad;margin-top:3px">${esc(tierLabel(a.tier))} · <span style="font-family:Menlo,Consolas,monospace;color:#f2efe9">${esc(a.seats)}</span>${a.moreSeats ? ` +${a.moreSeats}` : ''} · ${esc(a.format)}</div>
    <a href="${esc(safeUrl(a.buyUrl))}" style="display:inline-block;margin-top:8px;color:#f0b44c;font-weight:600;text-decoration:none;font-size:14px">Choose seats →</a>
  </td></tr>`).join('');
  const more = list.length > shown.length ? `<p style="font-size:14px;color:#bdb7ad">…and ${list.length - shown.length} more. <a href="${esc(appUrl)}" style="color:#f0b44c">Open SeatWatcher</a></p>` : '';
  return wrap(`
<div style="background:#161617;border:1px solid #2a2a2c;border-radius:12px;padding:20px">
  <div style="font-size:12px;color:#f0b44c;font-weight:600">${list.length} showtimes</div>
  <div style="font-size:22px;font-weight:600;margin:6px 0 4px">${esc(movie)}</div>
  <div style="font-size:14px;color:#bdb7ad">Best seats first. Each link starts checkout for that showing on Cineplex.</div>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin-top:12px">${rows}</table>
  ${more}
</div>`);
}

// ---------- new screenings / schedule ----------
export interface ShowItem { day: string; time: string; theatre: string; format: string; buyUrl: string }
export function newShowsTelegram(movie: string, shows: ShowItem[]): string {
  const lines = shows.slice(0, 10).map((s) => `• <b>${esc(s.day)} ${esc(s.time)}</b> · ${esc(s.theatre)}\n  ${esc(s.format)} · <a href="${esc(safeUrl(s.buyUrl))}">Open</a>`);
  if (shows.length > 10) lines.push(`…and ${shows.length - 10} more`);
  return `<b>New screening${shows.length === 1 ? '' : 's'} — ${esc(movie)}</b>\nMatches your format and time. Your seats aren’t free in ${shows.length === 1 ? 'it' : 'them'} yet; SeatWatcher keeps watching.\n\n${lines.join('\n')}`;
}
export function newShowsEmail(movie: string, shows: ShowItem[]): string {
  const rows = shows.slice(0, 20).map((s) => `<tr><td style="padding:10px 0;border-top:1px solid #2a2a2c;font-size:15px"><b>${esc(s.day)} · ${esc(s.time)}</b> <span style="color:#8a857d">· ${esc(s.theatre)}</span><div style="font-size:13px;color:#bdb7ad">${esc(s.format)} · <a href="${esc(safeUrl(s.buyUrl))}" style="color:#f0b44c">Open</a></div></td></tr>`).join('');
  return wrap(`<div style="background:#161617;border:1px solid #2a2a2c;border-radius:12px;padding:20px">
  <div style="font-size:12px;color:#f0b44c;font-weight:600">New screening${shows.length === 1 ? '' : 's'}</div>
  <div style="font-size:22px;font-weight:600;margin:6px 0 4px">${esc(movie)}</div>
  <div style="font-size:14px;color:#bdb7ad">These match your format and time. Your seats aren’t free in them yet, so SeatWatcher keeps watching and alerts you when they are.</div>
  <table role="presentation" style="width:100%;border-collapse:collapse;margin-top:12px">${rows}</table></div>`);
}

export function scheduleTelegram(movie: string, dates: string[]): string {
  return `<b>Showtimes are out — ${esc(movie)}</b>\n${dates.length} matching date${dates.length === 1 ? '' : 's'} now on sale. SeatWatcher is checking seats.`;
}
export function scheduleEmail(movie: string, dates: string[]): string {
  return wrap(`<div style="background:#161617;border:1px solid #2a2a2c;border-radius:12px;padding:20px">
  <div style="font-size:12px;color:#f0b44c;font-weight:600">Showtimes released</div>
  <div style="font-size:22px;font-weight:600;margin:6px 0 4px">${esc(movie)}</div>
  <div style="font-size:14px;color:#bdb7ad">${dates.length} matching date${dates.length === 1 ? '' : 's'} now on sale. SeatWatcher is checking seats and will alert you when yours are free.</div></div>`);
}
