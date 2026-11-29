// Health, split into the parts that can fail independently. A working web server says nothing about
// whether seats are being watched, so "ok" means the whole pipeline (poller → Cineplex → delivery) works.
import { listBookableMovies } from './cineplex/catalog';
import { getConfig } from './config';
import { email } from './notify/email';
import { tg } from './notify/telegram';
import { svc } from './supabase';

export type Monitoring = 'ok' | 'stale' | 'never';
export interface Health {
  ok: boolean;
  database: boolean;               // can the app read its own tables?
  monitoring: Monitoring;          // is the scheduled poller running?
  lastPollAgoSec: number | null;
  activeWatchers: number;
  cineplexReachable: boolean;
  notifyFailures: number;          // undelivered alerts in the last 24 h
  recentErrors: number;            // provider/poll errors in the last 30 min
  problems: string[];
}

// The cron hits /api/poll every minute and stamps last_poll_run each time, whether or not any watcher
// is due. 20 min tolerates a slow or skipped scheduler tick without hiding a dead one for long.
const STALE_SEC = 20 * 60;

export function monitoringState(lastPollAgoSec: number | null): Monitoring {
  if (lastPollAgoSec === null) return 'never';
  return lastPollAgoSec > STALE_SEC ? 'stale' : 'ok';
}

export async function checkHealth(): Promise<Health> {
  const db = svc();
  const problems: string[] = [];

  const lastRun = await getConfig<string | null>('last_poll_run', null);
  const lastPollAgoSec = lastRun ? Math.round((Date.now() - new Date(lastRun).getTime()) / 1000) : null;
  const monitoring = monitoringState(lastPollAgoSec);

  const { count: activeWatchers, error: dbError } = await db.from('watchers').select('id', { count: 'exact', head: true }).in('status', ['active', 'waiting_schedule']);
  // every read below silently degrades on a DB error, so check reachability explicitly
  const database = !dbError;
  if (dbError) problems.push(`The database is rejecting SeatWatcher (${(dbError as { code?: string }).code || 'error'}: ${dbError.message || 'no detail'}) — check SUPABASE_SERVICE_ROLE_KEY`);
  const since30m = new Date(Date.now() - 30 * 60e3).toISOString();
  const since24h = new Date(Date.now() - 24 * 3600e3).toISOString();
  const { count: recentErrors } = await db.from('poll_log').select('id', { count: 'exact', head: true }).like('outcome', '%error%').neq('outcome', 'notify_error').gte('ts', since30m);
  const { count: notifyFailures } = await db.from('poll_log').select('id', { count: 'exact', head: true }).eq('outcome', 'notify_error').gte('ts', since24h);

  let cineplexReachable = true;
  try { const m = await listBookableMovies(); if (!m.length) throw new Error('empty'); }
  catch { cineplexReachable = false; problems.push('Cineplex isn’t responding — checks will resume automatically when it does'); }

  const active = activeWatchers ?? 0;
  if (monitoring === 'never') problems.push('The scheduled checker has never run — confirm the /api/poll cron is configured');
  else if (monitoring === 'stale') problems.push(`The scheduled checker last ran ${Math.round(lastPollAgoSec! / 60)} min ago — the cron may be down`);
  if ((notifyFailures ?? 0) > 0) problems.push(`${notifyFailures} alert${notifyFailures === 1 ? '' : 's'} failed to deliver in the last day — check email/Telegram settings`);
  if ((recentErrors ?? 0) >= 5) problems.push(`${recentErrors} Cineplex request errors in the last 30 min`);

  // Monitoring problems only make the system unhealthy when there's something to watch.
  const monitoringBad = monitoring !== 'ok' && active > 0;
  return {
    ok: database && cineplexReachable && !monitoringBad && !(notifyFailures ?? 0) && (recentErrors ?? 0) < 5,
    database, monitoring, lastPollAgoSec, activeWatchers: active, cineplexReachable,
    notifyFailures: notifyFailures ?? 0, recentErrors: recentErrors ?? 0, problems,
  };
}

// keep the shared free-tier DB tidy — bound unbounded table growth
async function purgeOld() {
  const db = svc();
  try { await db.from('cpx_cache').delete().lt('fetched_at', new Date(Date.now() - 24 * 3600e3).toISOString()); } catch {}
  try { await db.from('poll_log').delete().lt('ts', new Date(Date.now() - 7 * 24 * 3600e3).toISOString()); } catch {}
}

// Daily watchdog cron. Operational alerts go to the operator (same channels for this single-user
// install) and are deduped for 6 h; they're never mixed into seat alerts.
export async function healthWatchdog(heartbeat = true): Promise<Health> {
  const db = svc();
  await purgeOld();
  const h = await checkHealth();
  const nowIso = new Date().toISOString();

  if (!h.ok) {
    const since = new Date(Date.now() - 6 * 3600e3).toISOString();
    const { data: recent } = await db.from('poll_log').select('id').eq('outcome', 'health_alert').gte('ts', since).limit(1).maybeSingle();
    if (!recent) {
      await tg(`<b>SeatWatcher needs attention</b>\n${h.problems.map((p) => '• ' + p).join('\n')}`);
      await email('SeatWatcher needs attention', `<p>${h.problems.join('<br>')}</p>`);
      await db.from('poll_log').insert({ outcome: 'health_alert', note: h.problems.join(' | '), ts: nowIso });
    }
  } else if (heartbeat) {
    const age = h.lastPollAgoSec === null ? 'n/a' : `${Math.round(h.lastPollAgoSec / 60)}m ago`;
    await tg(`SeatWatcher is healthy — ${h.activeWatchers} active watch${h.activeWatchers === 1 ? '' : 'es'}, last check ${age}.`);
    await db.from('poll_log').insert({ outcome: 'heartbeat', note: `active=${h.activeWatchers}`, ts: nowIso });
  }
  return h;
}
