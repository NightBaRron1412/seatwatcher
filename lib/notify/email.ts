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
