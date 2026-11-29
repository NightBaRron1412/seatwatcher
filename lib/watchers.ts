// Two-phase poll engine: waiting_schedule (Phase A) + active seat watch (Phase B).
// Cost-aware: pre-filters by the free seatsRemaining, orders soonest-first, budgets seat-map
// fetches per cycle and per run, and uses UTC timestamps for all time math.
import { bookableDates, listSessions } from './cineplex/catalog';
import { getConfig, setConfig, inQuietHours, nowHourET, type QuietHours } from './config';
import { getSeatMap } from './cineplex/seats';
import { matchSeats, matchSignature, sigTier, tierRank } from './match';
import { email } from './notify/email';
import { tg } from './notify/telegram';
import {
  digestEmail, digestSubject, digestTelegram, matchEmail, matchSubject, matchTelegram,
  esc, newShowsEmail, newShowsTelegram, scheduleEmail, scheduleTelegram, type AlertItem, type ShowItem,
} from './notify/alerts';
import { svc } from './supabase';
import { summarize } from './describe';
import { fmtClock, fmtDay, msUntil } from './time';
import type { Session, SeatRule, Watcher } from './types';

const HOUR = 3600e3;
const ANY_DAY_CAP = 7;            // "any bookable day" -> only seat-scan the next N days
const SEAT_FETCH_BUDGET = 40;     // max seat-map fetches per watcher per cycle
const ALERT_CAP = 3;              // >this many new matches in one cycle -> one organised digest
const NEAR_MS = 2 * HOUR;         // "near showtime" => always re-check + fast cadence
// Re-alert the same showtime at most this often. Seats flap when someone abandons checkout, so a
// reopening is worth an alert — but not one per minute.
const REALERT_MS = 30 * 60e3;
const RUN_BUDGET_MS = 45_000;     // stay well inside the 60 s function limit; leftovers run next minute

// day-of-week for a 'YYYY-MM-DD' string (0=Sun..6=Sat), tz-independent
function dow(d: string): number { return new Date(d + 'T12:00:00Z').getUTCDay(); }

function desiredDates(w: Watcher, published: string[]): string[] {
  const pub = new Set(published);
  const wd = w.weekdays && w.weekdays.length ? new Set(w.weekdays) : null;
  let base: string[];
  if (w.target_dates && w.target_dates.length) base = w.target_dates.filter((d) => pub.has(d));
  else if (w.date_range_start || w.date_range_end) // open-ended on either side ("from Dec 17")
    base = published.filter((d) => (!w.date_range_start || d >= w.date_range_start) && (!w.date_range_end || d <= w.date_range_end));
  else if (w.target_date) base = pub.has(w.target_date) ? [w.target_date] : [];
  else base = wd ? published : published.slice(0, ANY_DAY_CAP); // any: bounded unless a weekday filter narrows it
  return wd ? base.filter((d) => wd.has(dow(d))) : base;
}

// today's date in America/Toronto as 'YYYY-MM-DD'
function todayET(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
// the last calendar date a fixed-date watcher cares about; null = open-ended
function latestTarget(w: Watcher): string | null {
  if (w.target_dates && w.target_dates.length) return w.target_dates.slice().sort().pop()!;
  if (w.date_range_end) return w.date_range_end;
  if (w.date_range_start) return null; // "from <date>" never expires by date
  if (w.target_date) return w.target_date;
  return null;
}
export function isExpired(w: Watcher, today = todayET()): boolean {
  const lt = latestTarget(w);
  return lt != null && lt < today;
}

// Format gate. Tags are compared EXACTLY (case-insensitive) — "IMAX" never matches "IMAX 70mm",
// "3D" never matches "D-BOX". D-BOX is a seating area inside a showing, not a showing format, so it
// is enforced per seat (effectiveRule) instead of here.
const norm = (x: string) => x.trim().toLowerCase();
const DBOX = 'd-box';
export function formatOk(w: Watcher, experienceTypes: string[]): boolean {
  const tags = new Set(experienceTypes.map(norm));
  const all = (w.formats_all && w.formats_all.length ? w.formats_all : (w.format_filter ? [w.format_filter] : [])).map(norm);
  const none = (w.formats_none || []).map(norm).filter((f) => f !== DBOX);
  if (!all.every((f) => tags.has(f))) return false;
  if (none.some((f) => tags.has(f))) return false;
  return true;
}
export function effectiveRule(w: Watcher): SeatRule {
  const r = { ...w.rules };
  if ((w.formats_all || []).map(norm).includes(DBOX)) r.seatType = 'dbox';
  else if ((w.formats_none || []).map(norm).includes(DBOX) && (r.seatType ?? 'any') === 'any') r.seatType = 'standard';
  return r;
}

// local ET hour (0-23) from an ET wall-clock ISO string "YYYY-MM-DDTHH:mm:ss"
function localHour(iso: string): number { return Number(iso.slice(11, 13)); }
function inTimeWindow(w: Watcher, iso: string): boolean {
  const h = localHour(iso);
  if (w.earliest_hour != null && h < w.earliest_hour) return false;
  if (w.latest_hour != null && h > w.latest_hour) return false;
  return true;
}
// soft window: outside it a match only counts if its tier reaches rules.offPeakMinTier
export function inPreferredWindow(r: SeatRule, iso: string): boolean {
  const h = localHour(iso);
  if (r.preferFromHour != null && h < r.preferFromHour) return false;
  if (r.preferToHour != null && h > r.preferToHour) return false;
  return true;
}

async function log(watcher_id: string | null, outcome: string, note = '') {
  try { await svc().from('poll_log').insert({ watcher_id, outcome, note }); } catch {}
}

function cadence(sessions: Session[]): number {
  let soonest = Infinity, tight = false;
  for (const s of sessions) {
    const dt = msUntil(s.startDateTimeUtc);
    if (dt > 0 && dt < soonest) soonest = dt;
    if (s.seatsRemaining > 0 && s.seatsRemaining <= 15) tight = true;
  }
  if (soonest < NEAR_MS || tight) return 60;
  if (soonest < 24 * HOUR) return 300;
  return 900;
}

// Should this transition alert? Pure, so the dedupe policy is unit-tested.
// 'wait' = it WOULD alert, but this showtime alerted under 30 min ago. The caller must not store the
// new signature then, or the change is forgotten by the time the wait ends.
export type AlertDecision = 'alert' | 'wait' | 'no';
export function shouldAlert(o: {
  prevSig: string; sig: string; prevSeats: number | null | undefined; notifiedAt: string | null | undefined;
  reopenOnly: boolean; now?: number;
}): AlertDecision {
  const { prevSig, sig } = o;
  if (!sig) return 'no';
  const transition = !prevSig
    ? !o.reopenOnly || o.prevSeats === 0 // reopen-only: must have been sold out before
    : tierRank(sigTier(sig)) > tierRank(sigTier(prevSig)); // better seats than we last reported
  if (!transition) return 'no';
  const now = o.now ?? Date.now();
  return !o.notifiedAt || now - new Date(o.notifiedAt).getTime() > REALERT_MS ? 'alert' : 'wait';
}

interface Seen { showtime_id: number; last_signature: string; seats_remaining: number | null; notified_at: string | null }
interface Candidate { s: Session; theatreId: number; tName: string }
interface Hit { item: AlertItem; showtimeId: number; prevSig: string }

const fmtTags = (tags: string[], r: SeatRule) =>
  tags.filter((t) => r.seatType === 'dbox' || norm(t) !== DBOX).join(' · ') || 'Regular';

export async function pollWatcher(w: Watcher, quiet = false, deadline = Infinity): Promise<{ interval: number; note: string }> {
  const db = svc();
  const rule = effectiveRule(w);

  // ---- Terminal: fixed date(s) already in the past -> done, stop polling ----
  if (isExpired(w)) {
    if (w.status !== 'done') await db.from('watchers').update({ status: 'done' }).eq('id', w.id);
    await log(w.id, 'done', 'target date passed');
    return { interval: 86400, note: 'done' };
  }

  const published = await bookableDates(w.film_id);
  const dates = desiredDates(w, published);

  // ---- Phase A: desired date(s) not yet published (future, not yet released) ----
  if (dates.length === 0) {
    if (w.status !== 'waiting_schedule')
      await db.from('watchers').update({ status: 'waiting_schedule' }).eq('id', w.id);
    await log(w.id, 'polled', 'waiting_schedule'); // record the check so freshness is accurate
    return { interval: 900, note: 'waiting_schedule' };
  }
  const justReleased = w.status === 'waiting_schedule';
  if (justReleased) {
    // quiet hours: stay in waiting_schedule so the release alert goes out on the first check after them
    if (quiet) { await log(w.id, 'polled', 'schedule out; held for quiet hours'); return { interval: 900, note: 'held' }; }
    await deliver(w, () => tg(scheduleTelegram(w.movie_title, dates)),
      () => email(`Showtimes are out · ${w.movie_title}`, scheduleEmail(w.movie_title, dates)));
    await db.from('watchers').update({ status: 'active' }).eq('id', w.id);
    await log(w.id, 'schedule_released', dates.join(','));
  }

  // ---- gather candidate sessions across theatres × dates ----
  const candidates: Candidate[] = [];
  let gatherError = false;
  for (const theatreId of w.theatre_ids) {
    const tName = w.theatre_names[w.theatre_ids.indexOf(theatreId)] || String(theatreId);
    for (const date of dates) {
      let sessions: Session[];
      try { sessions = await listSessions(theatreId, w.film_id, date); }
      catch (e) { gatherError = true; await log(w.id, 'showtimes_error', `${theatreId}/${date}: ${(e as Error).message}`); continue; }
      for (const s of sessions) {
        if (s.isInThePast || msUntil(s.startDateTimeUtc) <= 0 || !s.isReservedSeating || !s.isEnabledOnline) continue;
        if (!formatOk(w, s.experienceTypes)) continue;
        if (!inTimeWindow(w, s.startDateTime)) continue;
        candidates.push({ s, theatreId, tName });
      }
    }
  }
  // soonest first — so the seat-fetch budget is spent on the most urgent showtimes
  candidates.sort((a, b) => msUntil(a.s.startDateTimeUtc) - msUntil(b.s.startDateTimeUtc));

  // existing state for dedupe (one read) + whether this watcher has been checked before
  const { data: seenRows } = await db.from('showtimes_seen').select('showtime_id,last_signature,seats_remaining,notified_at').eq('watcher_id', w.id);
  const seen = new Map<number, Seen>((seenRows || []).map((r: Seen) => [r.showtime_id, r]));
  let seeded = seen.size > 0;
  if (!seeded && rule.notifyNewShowtimes) {
    const { data: prior } = await db.from('poll_log').select('id').eq('watcher_id', w.id).eq('outcome', 'polled').limit(1);
    seeded = !!prior?.length;
  }

  let fetches = 0, truncated = 0;
  const hits: Hit[] = [];
  const newShows: ShowItem[] = [];
  for (const { s, theatreId, tName } of candidates) {
    const prev = seen.get(s.showtimeId);
    const prevSig = prev?.last_signature ?? '';
    const isNewShow = !prev && seeded && !justReleased && !!rule.notifyNewShowtimes;

    if (s.isSoldOut) {
      await upsertSeen(w.id, s, theatreId, '', s.buyUrl);
      if (isNewShow) newShows.push(showItem(s, tName, rule));
      continue;
    }

    const near = msUntil(s.startDateTimeUtc) < NEAR_MS;
    const countChanged = !prev || prev.seats_remaining !== s.seatsRemaining;
    // Fetch the seat map on first sight, whenever seatsRemaining changed (so a matched badge updates
    // when those seats get taken), or near showtime. seatsRemaining comes from the cached showtimes
    // call, so this is bounded; the transition-based alert prevents floods.
    const needFetch = !prev || countChanged || near;

    let sig = prevSig;
    let item: AlertItem | null = null;
    if (needFetch) {
      if (fetches >= SEAT_FETCH_BUDGET || Date.now() > deadline) {
        truncated++;
        // remember we've seen it (so it isn't "new" again) but force a fetch next cycle
        if (!prev) { await upsertSeen(w.id, s, theatreId, '', s.buyUrl, null); if (isNewShow) newShows.push(showItem(s, tName, rule)); }
        continue;
      }
      try {
        const map = await getSeatMap(theatreId, s.showtimeId);
        fetches++;
        const m = matchSeats(map, rule);
        sig = matchSignature(m);
        // off-peak showtimes only count when the seats are good enough
        if (sig && m.pick && !inPreferredWindow(rule, s.startDateTime) && tierRank(m.pick.tier) < tierRank(rule.offPeakMinTier ?? 'acceptable')) sig = '';
        if (sig && m.pick) {
          item = {
            movie: w.movie_title, posterUrl: w.poster_url, theatre: tName,
            day: fmtDay(s.startDateTime), time: fmtClock(s.startDateTime), format: fmtTags(s.experienceTypes, rule),
            auditorium: s.auditorium, seats: summarize(m.pick.seats), moreSeats: m.matchedSeats.length - m.pick.seats.length,
            tier: m.pick.tier, reason: m.pick.reason, buyUrl: s.buyUrl, verifiedAt: new Date().toISOString(),
          };
        }
      } catch (e) { await log(w.id, 'seatmap_error', `${s.showtimeId}: ${(e as Error).message}`); continue; }
    }

    const decision = item ? shouldAlert({ prevSig, sig, prevSeats: prev?.seats_remaining, notifiedAt: prev?.notified_at, reopenOnly: w.notify_on_reopen }) : 'no';
    // 'wait': keep the old signature and force a re-read, so the change still alerts once the wait ends
    if (decision === 'wait') await upsertSeen(w.id, s, theatreId, prevSig, s.buyUrl, null);
    else await upsertSeen(w.id, s, theatreId, sig, s.buyUrl);
    if (decision === 'alert') hits.push({ item: item!, showtimeId: s.showtimeId, prevSig });
    else if (isNewShow) newShows.push(showItem(s, tName, rule));
  }

  // ---- Dispatch ----
  // Quiet hours: hold delivery (matches stay visible in-app; a wake digest is sent when quiet ends).
  let alerts = 0;
  if (hits.length && quiet) {
    await log(w.id, 'alert_suppressed', `${hits.length} match(es) held (quiet hours)`);
  } else if (hits.length) {
    const appUrl = process.env.APP_BASE_URL || 'https://seatwatcher.vercel.app';
    const delivered: number[] = [];
    if (hits.length <= ALERT_CAP) {
      for (const h of hits) {
        const ok = await deliver(w,
          () => tg(matchTelegram(h.item), h.item.buyUrl),
          () => email(matchSubject(h.item), matchEmail(h.item)));
        await log(w.id, ok ? 'alert' : 'notify_error', `${h.item.theatre} · ${h.item.day} ${h.item.time} · ${h.item.seats} (${h.item.tier})`);
        if (ok) delivered.push(h.showtimeId);
      }
    } else {
      const items = hits.map((h) => h.item);
      const ok = await deliver(w,
        () => tg(digestTelegram(w.movie_title, items, appUrl), appUrl),
        () => email(digestSubject(w.movie_title, items.length), digestEmail(w.movie_title, items, appUrl)));
      await log(w.id, ok ? 'alert' : 'notify_error', `${hits.length} matching showtimes (digest)`);
      if (ok) delivered.push(...hits.map((h) => h.showtimeId));
    }
    if (delivered.length)
      await db.from('showtimes_seen').update({ notified_at: new Date().toISOString() }).eq('watcher_id', w.id).in('showtime_id', delivered);
    // Undelivered: roll the signature back and force a seat-map re-read, so the next cycle sees the
    // same transition and retries (without seats_remaining=null it would reuse the old signature).
    for (const h of hits) if (!delivered.includes(h.showtimeId))
      await db.from('showtimes_seen').update({ last_signature: h.prevSig, seats_remaining: null }).eq('watcher_id', w.id).eq('showtime_id', h.showtimeId);
    alerts = delivered.length;
  }
  if (newShows.length && !quiet) {
    const ok = await deliver(w,
      () => tg(newShowsTelegram(w.movie_title, newShows), newShows[0].buyUrl),
      () => email(`New screening${newShows.length === 1 ? '' : 's'} · ${w.movie_title}`, newShowsEmail(w.movie_title, newShows)));
    await log(w.id, ok ? 'new_showtimes' : 'notify_error', `${newShows.length} new: ${newShows.map((x) => `${x.day} ${x.time}`).join(', ')}`);
  }

  await purgePast(w.id);
  // drop future rows that no longer match current filters (e.g. after tightening time/rows/format).
  // Only when this cycle fully enumerated sessions (no API errors), so we never delete valid rows.
  if (!gatherError) {
    const validIds = candidates.map((c) => c.s.showtimeId);
    let q = svc().from('showtimes_seen').delete().eq('watcher_id', w.id).gte('starts_at', new Date().toISOString());
    if (validIds.length) q = q.not('showtime_id', 'in', `(${validIds.join(',')})`);
    try { await q; } catch {}
  }
  const interval = cadence(candidates.map((c) => c.s));
  await log(w.id, 'polled', `sessions=${candidates.length} fetches=${fetches} alerts=${alerts}${truncated ? ` deferred=${truncated}` : ''} interval=${interval}s`);
  return { interval: truncated ? 60 : interval, note: `sessions=${candidates.length} alerts=${alerts}` };
}

function showItem(s: Session, tName: string, r: SeatRule): ShowItem {
  return { day: fmtDay(s.startDateTime), time: fmtClock(s.startDateTime), theatre: tName, format: fmtTags(s.experienceTypes, r), buyUrl: s.buyUrl };
}

// Sends on each enabled channel; true if at least one channel delivered. A watcher with every
// channel off counts as delivered (nothing to retry — matches still show in the app).
async function deliver(w: Watcher, telegram: () => Promise<boolean>, mail: () => Promise<boolean>): Promise<boolean> {
  const jobs: Promise<boolean>[] = [];
  if (w.channels?.telegram) jobs.push(telegram());
  if (w.channels?.email) jobs.push(mail());
  if (!jobs.length) return true;
  return (await Promise.all(jobs)).some(Boolean);
}

export { summarize };

// Record a showtime's state. Errors used to be ignored: a lost write made the next cycle treat the
// showtime as never seen (a false "new screening", or a repeat alert). Retry once, then log loudly.
async function upsertSeen(watcher_id: string, s: Session, theatreId: number, sig: string, buyUrl = '', seats: number | null = s.seatsRemaining) {
  const row = {
    watcher_id, showtime_id: s.showtimeId, theatre_id: theatreId,
    starts_at: s.startDateTimeUtc, format: s.experienceTypes.join(', '),
    last_signature: sig, seats_remaining: seats, buy_url: buyUrl, updated_at: new Date().toISOString(),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await svc().from('showtimes_seen').upsert(row, { onConflict: 'watcher_id,showtime_id' });
    if (!error) return;
    if (attempt) await log(watcher_id, 'db_error', `showtimes_seen ${s.showtimeId}: ${error.message || error.code}`);
  }
}

async function purgePast(watcher_id: string) {
  try { await svc().from('showtimes_seen').delete().eq('watcher_id', watcher_id).lt('starts_at', new Date().toISOString()); } catch {}
}

// select due watchers and poll them, updating next_poll_at
export async function runDueWatchers(limit = 25): Promise<{ polled: number; skipped?: string }> {
  const db = svc();
  const nowIso = new Date().toISOString();
  // heartbeat: proves the poller ran, independent of whether any watcher is actively seat-watching
  await setConfig('last_poll_run', nowIso);

  // Atomic overlap guard: compare-and-set on app_config.updated_at, so two concurrent cron hits can't
  // both win (the old read-then-write lock could). A crashed run's lock expires after 90 s.
  await db.from('app_config').upsert({ key: 'poll_lock', value: 0, updated_at: new Date(0).toISOString() }, { onConflict: 'key', ignoreDuplicates: true });
  const { data: got, error: lockErr } = await db.from('app_config').update({ value: nowIso, updated_at: nowIso })
    .eq('key', 'poll_lock').lt('updated_at', new Date(Date.now() - 90_000).toISOString()).select('key');
  // a DB failure must surface (the cron sees a 5xx), not masquerade as "another run holds the lock"
  if (lockErr) throw new Error(`database: ${lockErr.message || lockErr.code || 'error'}`);
  if (!got?.length) return { polled: 0, skipped: 'locked' };
  try {
    return await runDueInner(db, nowIso, limit);
  } finally {
    await db.from('app_config').update({ updated_at: new Date(0).toISOString() }).eq('key', 'poll_lock');
  }
}

async function runDueInner(db: ReturnType<typeof svc>, nowIso: string, limit: number): Promise<{ polled: number }> {
  const deadline = Date.now() + RUN_BUDGET_MS;
  // quiet hours: suppress delivery now; when quiet ends, send each watcher a "what's available" digest
  const quietCfg = await getConfig<QuietHours | null>('quiet', null);
  const quiet = inQuietHours(quietCfg, nowHourET());
  const wasQuiet = await getConfig<boolean>('last_quiet', false);
  if (wasQuiet && !quiet) await wakeDigest();
  if (quiet !== wasQuiet) await setConfig('last_quiet', quiet);

  // most overdue first, so a backlog after downtime drains fairly
  const { data: due, error: dueErr } = await db.from('watchers').select('*')
    .in('status', ['active', 'waiting_schedule']).lte('next_poll_at', nowIso)
    .or(`snooze_until.is.null,snooze_until.lte.${nowIso}`).order('next_poll_at', { ascending: true }).limit(limit);
  if (dueErr) throw new Error(`database: ${dueErr.message || dueErr.code || 'error'}`);
  let polled = 0;
  for (const w of (due || []) as Watcher[]) {
    if (Date.now() > deadline) break; // the rest stay due and run on the next minute
    try {
      const { interval } = await pollWatcher(w, quiet, deadline);
      await db.from('watchers').update({
        next_poll_at: new Date(Date.now() + interval * 1000).toISOString(), poll_interval_sec: interval,
      }).eq('id', w.id);
    } catch (e) {
      // isolate failures: one watcher's provider error never blocks the others
      await log(w.id, 'poll_error', (e as Error).message);
      await db.from('watchers').update({ next_poll_at: new Date(Date.now() + 300e3).toISOString() }).eq('id', w.id);
    }
    polled++;
  }
  return { polled };
}

// Sent once when quiet hours end: per active watcher, how many showtimes currently match.
async function wakeDigest() {
  const db = svc();
  const appUrl = process.env.APP_BASE_URL || 'https://seatwatcher.vercel.app';
  const { data: ws } = await db.from('watchers').select('*').in('status', ['active', 'waiting_schedule']);
  for (const w of (ws || []) as Watcher[]) {
    const { count } = await db.from('showtimes_seen').select('id', { count: 'exact', head: true })
      .eq('watcher_id', w.id).neq('last_signature', '').gte('starts_at', new Date().toISOString());
    if (!count) continue;
    const plain = `${count} showtime${count === 1 ? '' : 's'} for ${w.movie_title} had your seats overnight. Seats may have sold since; open SeatWatcher for live status.`;
    const html = esc(plain).replace(esc(w.movie_title), `<b>${esc(w.movie_title)}</b>`);
    await deliver(w, () => tg(html, appUrl),
      () => email(`${count} showtimes with your seats · ${w.movie_title}`, `<p>${html}</p><p><a href="${esc(appUrl)}">Open SeatWatcher</a></p>`));
    await log(w.id, 'wake_digest', `${count} current matches`);
  }
}

export { desiredDates, cadence, inTimeWindow };
