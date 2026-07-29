// Resend email. Fail-soft.
import { Resend } from 'resend';

const KEY = process.env.RESEND_API_KEY;
const FROM = process.env.ALERT_EMAIL_FROM || 'onboarding@resend.dev';
const TO = process.env.ALERT_EMAIL_TO;

export async function email(subject: string, html: string, to = TO): Promise<boolean> {
  if (!KEY || !to) return false;
  try {
    const r = new Resend(KEY);
    const { error } = await r.emails.send({ from: FROM, to, subject, html });
    return !error;
  } catch {
    return false;
  }
}

export function seatAlertHtml(o: {
  movie: string; theatre: string; when: string; seats: string; format: string; buyUrl: string;
}): string {
  return `
  <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:auto;background:#0e0f13;color:#f4f4f5;border-radius:16px;overflow:hidden;border:1px solid #26272b">
    <div style="padding:20px 24px;background:linear-gradient(135deg,#e11d48,#7c3aed)">
      <div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;opacity:.85">SeatWatcher · match found</div>
      <div style="font-size:22px;font-weight:700;margin-top:4px">${o.movie}</div>
    </div>
    <div style="padding:22px 24px">
      <table style="width:100%;font-size:15px;line-height:1.9;border-collapse:collapse">
        <tr><td style="opacity:.6;width:96px">Theatre</td><td>${o.theatre}</td></tr>
        <tr><td style="opacity:.6">Showtime</td><td>${o.when}</td></tr>
        <tr><td style="opacity:.6">Format</td><td>${o.format || 'Regular'}</td></tr>
        <tr><td style="opacity:.6">Seats</td><td style="font-weight:700;color:#34d399">${o.seats}</td></tr>
      </table>
      <a href="${o.buyUrl}" style="display:block;text-align:center;margin-top:20px;background:#e11d48;color:#fff;text-decoration:none;padding:14px;border-radius:12px;font-weight:700">🎟️ Grab these seats</a>
      <div style="opacity:.5;font-size:12px;margin-top:14px">Seats sell fast — this link opens Cineplex's seat picker.</div>
    </div>
  </div>`;
}
