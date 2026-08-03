// Health: is the poller running + can we still reach Cineplex? Alerts once when unhealthy.
import { listBookableMovies } from './cineplex/catalog';
import { getConfig } from './config';
import { email } from './notify/email';
import { tg } from './notify/telegram';
import { svc } from './supabase';

export interface Health {
  ok: boolean;
  lastPollAgoSec: number | null;
  activeWatchers: number;
  cineplexReachable: boolean;
  recentErrors: number;
  problems: string[];
}

// Far-off watchers poll on a 15-min cadence, so a "stale" flag must sit comfortably above that
// or normal gaps false-alarm. 35 min still catches a genuinely dead cron/pg_net within one heartbeat.
const STALE_SEC = 35 * 60;

export async function checkHealth(): Promise<Health> {
  const db = svc();
  const problems: string[] = [];

  // poller heartbeat: did runDueWatchers execute recently? (true even if all watchers are paused /
  // waiting-for-schedule, which is healthy). Falls back to the last seat-watch poll if never set.
  const lastRun = await getConfig<string | null>('last_poll_run', null);
  let lastPollAgoSec: number | null = lastRun ? Math.round((Date.now() - new Date(lastRun).getTime()) / 1000) : null;
  if (lastPollAgoSec === null) {
    const { data: lastPoll } = await db.from('poll_log').select('ts').eq('outcome', 'polled').order('ts', { ascending: false }).limit(1).maybeSingle();
    lastPollAgoSec = lastPoll?.ts ? Math.round((Date.now() - new Date(lastPoll.ts).getTime()) / 1000) : null;
  }

  // active watchers
  const { count: activeWatchers } = await db.from('watchers').select('id', { count: 'exact', head: true }).in('status', ['active', 'waiting_schedule']);

  // recent errors (last 30 min)
  const since = new Date(Date.now() - 30 * 60e3).toISOString();
  const { count: recentErrors } = await db.from('poll_log').select('id', { count: 'exact', head: true }).like('outcome', '%error%').gte('ts', since);

  // live adapter probe
  let cineplexReachable = true;
  try { const m = await listBookableMovies(); if (!m.length) throw new Error('empty'); }
  catch { cineplexReachable = false; problems.push('Cineplex API unreachable (endpoints may have changed or are blocked)'); }

  if ((activeWatchers ?? 0) > 0 && lastPollAgoSec !== null && lastPollAgoSec > STALE_SEC)
    problems.push(`Poller stale — last run ${Math.round(lastPollAgoSec / 60)} min ago (cron may be down)`);
  if ((activeWatchers ?? 0) > 0 && lastPollAgoSec === null)
    problems.push('Poller has never recorded a successful run');
  if ((recentErrors ?? 0) >= 5)
    problems.push(`${recentErrors} poll errors in the last 30 min`);

  return {
    ok: problems.length === 0,
    lastPollAgoSec, activeWatchers: activeWatchers ?? 0, cineplexReachable,
    recentErrors: recentErrors ?? 0, problems,
  };
}

// Called by the daily watchdog cron. Alerts on unhealthy (deduped 6h) + optional daily heartbeat.
// keep the shared free-tier DB tidy — bound unbounded table growth
async function purgeOld() {
  const db = svc();
  try { await db.from('cpx_cache').delete().lt('fetched_at', new Date(Date.now() - 24 * 3600e3).toISOString()); } catch {}
  try { await db.from('poll_log').delete().lt('ts', new Date(Date.now() - 7 * 24 * 3600e3).toISOString()); } catch {}
}

export async function healthWatchdog(heartbeat = true): Promise<Health> {
  const db = svc();
  await purgeOld();
  const h = await checkHealth();
  const nowIso = new Date().toISOString();

  if (!h.ok) {
    // dedupe: only alert if we haven't alerted in the last 6h
    const since = new Date(Date.now() - 6 * 3600e3).toISOString();
    const { data: recent } = await db.from('poll_log').select('id').eq('outcome', 'health_alert').gte('ts', since).limit(1).maybeSingle();
    if (!recent) {
      const body = `⚠️ <b>SeatWatcher health issue</b>\n${h.problems.map((p) => '• ' + p).join('\n')}`;
      await tg(body);
      await email('⚠️ SeatWatcher health issue', `<p>${h.problems.join('<br>')}</p>`);
      await db.from('poll_log').insert({ outcome: 'health_alert', note: h.problems.join(' | '), ts: nowIso });
    }
  } else if (heartbeat) {
    const age = h.lastPollAgoSec === null ? 'n/a' : `${Math.round(h.lastPollAgoSec / 60)}m ago`;
    await tg(`✅ SeatWatcher healthy — ${h.activeWatchers} active watcher(s), last poll ${age}.`);
    await db.from('poll_log').insert({ outcome: 'heartbeat', note: `active=${h.activeWatchers}`, ts: nowIso });
  }
  return h;
}
