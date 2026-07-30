// Two-phase poll engine: waiting_schedule (Phase A) + active seat watch (Phase B).
// Cost-aware: pre-filters by the free seatsRemaining, orders soonest-first, budgets
// seat-map fetches per cycle, and uses UTC timestamps for all time math.
import { bookableDates, listSessions } from './cineplex/catalog';
import { getSeatMap } from './cineplex/seats';
import { matchSeats, matchSignature } from './match';
import { email, seatAlertHtml } from './notify/email';
import { tg } from './notify/telegram';
import { svc } from './supabase';
import { fmtWhen, msUntil } from './time';
import type { Session, Watcher } from './types';

const HOUR = 3600e3;
const ANY_DAY_CAP = 7;            // "any bookable day" -> only seat-scan the next N days
const SEAT_FETCH_BUDGET = 40;     // max seat-map fetches per watcher per cycle
const NEAR_MS = 2 * HOUR;         // "near showtime" => always re-check + fast cadence

// day-of-week for a 'YYYY-MM-DD' string (0=Sun..6=Sat), tz-independent
function dow(d: string): number { return new Date(d + 'T12:00:00Z').getUTCDay(); }

function desiredDates(w: Watcher, published: string[]): string[] {
  const pub = new Set(published);
  const wd = w.weekdays && w.weekdays.length ? new Set(w.weekdays) : null;
  let base: string[];
  if (w.target_dates && w.target_dates.length) base = w.target_dates.filter((d) => pub.has(d));
  else if (w.date_range_start && w.date_range_end) base = published.filter((d) => d >= w.date_range_start! && d <= w.date_range_end!);
  else if (w.target_date) base = pub.has(w.target_date) ? [w.target_date] : [];
  else base = wd ? published : published.slice(0, ANY_DAY_CAP); // any: bounded unless a weekday filter narrows it
  return wd ? base.filter((d) => wd.has(dow(d))) : base;
}

// today's date in America/Toronto as 'YYYY-MM-DD'
function todayET(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
// the last calendar date a fixed-date watcher cares about; null = open-ended (any day)
function latestTarget(w: Watcher): string | null {
  if (w.target_dates && w.target_dates.length) return w.target_dates.slice().sort().pop()!;
  if (w.date_range_end) return w.date_range_end;
  if (w.target_date) return w.target_date;
  return null;
}
export function isExpired(w: Watcher, today = todayET()): boolean {
  const lt = latestTarget(w);
  return lt != null && lt < today;
}

// local ET hour (0-23) from an ET wall-clock ISO string "YYYY-MM-DDTHH:mm:ss"
function localHour(iso: string): number { return Number(iso.slice(11, 13)); }
function inTimeWindow(w: Watcher, iso: string): boolean {
  const h = localHour(iso);
  if (w.earliest_hour != null && h < w.earliest_hour) return false;
  if (w.latest_hour != null && h > w.latest_hour) return false;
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

interface Seen { showtime_id: number; last_signature: string; seats_remaining: number | null }
interface Candidate { s: Session; theatreId: number; tName: string }

export async function pollWatcher(w: Watcher): Promise<{ interval: number; note: string }> {
  const db = svc();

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
    return { interval: 900, note: 'waiting_schedule' };
  }
  if (w.status === 'waiting_schedule') {
    const msg = `📅 Schedule released for <b>${w.movie_title}</b> — now watching seats.`;
    if (w.channels.telegram) await tg(msg);
    if (w.channels.email) await email(`Schedule released: ${w.movie_title}`, `<p>${msg}</p>`);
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
        if (s.isInThePast || !s.isReservedSeating || !s.isEnabledOnline) continue;
        if (w.format_filter && !s.experienceTypes.some((x) => x.toLowerCase().includes(w.format_filter!.toLowerCase()))) continue;
        if (!inTimeWindow(w, s.startDateTime)) continue;
        candidates.push({ s, theatreId, tName });
      }
    }
  }
  // soonest first — so the seat-fetch budget is spent on the most urgent showtimes
  candidates.sort((a, b) => msUntil(a.s.startDateTimeUtc) - msUntil(b.s.startDateTimeUtc));

  // existing state for dedupe (one read)
  const { data: seenRows } = await db.from('showtimes_seen').select('showtime_id,last_signature,seats_remaining').eq('watcher_id', w.id);
  const seen = new Map<number, Seen>((seenRows || []).map((r: Seen) => [r.showtime_id, r]));

  let fetches = 0, alerts = 0, truncated = 0;
  for (const { s, theatreId, tName } of candidates) {
    const prev = seen.get(s.showtimeId);
    const prevSig = prev?.last_signature ?? '';

    if (s.isSoldOut) { await upsertSeen(w.id, s, theatreId, '', s.buyUrl); continue; }

    const near = msUntil(s.startDateTimeUtc) < NEAR_MS;
    const countChanged = !prev || prev.seats_remaining !== s.seatsRemaining;
    const needFetch = near || countChanged || prev === undefined;

    let sig = prevSig;
    let matched: string[] = [];
    if (needFetch) {
      if (fetches >= SEAT_FETCH_BUDGET) { truncated++; continue; } // defer; keep prev state, don't alter
      try {
        const map = await getSeatMap(theatreId, s.showtimeId);
        const m = matchSeats(map, w.rules);
        sig = matchSignature(m);
        matched = m.matchedSeats;
        fetches++;
      } catch (e) { await log(w.id, 'seatmap_error', `${s.showtimeId}: ${(e as Error).message}`); continue; }
    }

    await upsertSeen(w.id, s, theatreId, sig, s.buyUrl);
    // First time we ever see this showtime: record a silent baseline, never alert.
    // You only get pinged when availability CHANGES after you started watching — no flood on create/edit.
    if (prev === undefined) continue;
    const prevSoldOut = prev.seats_remaining === 0;
    const reopenOk = !w.notify_on_reopen || prevSoldOut; // reopen-mode: only after a sell-out
    if (sig && sig !== prevSig && reopenOk) {
      const seatsLabel = summarize(matched);
      const when = fmtWhen(s.startDateTime);
      const fmt = s.experienceTypes.join(', ');
      if (w.channels.telegram)
        await tg(`🎟️ <b>${w.movie_title}</b>\n${tName} · ${when}\nSeats: <b>${seatsLabel}</b> (${fmt || 'Regular'})`, s.buyUrl);
      if (w.channels.email)
        await email(`🎟️ Seat found: ${w.movie_title} — ${seatsLabel}`,
          seatAlertHtml({ movie: w.movie_title, theatre: tName, when, seats: seatsLabel, format: fmt, buyUrl: s.buyUrl }));
      await db.from('showtimes_seen').update({ notified_at: new Date().toISOString() }).eq('watcher_id', w.id).eq('showtime_id', s.showtimeId);
      alerts++;
    }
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
  return { interval, note: `sessions=${candidates.length} alerts=${alerts}` };
}

// compress ["J5","J6","J7"] -> "J5–J7"; multiple rows joined by ", "
export function summarize(seats: string[]): string {
  if (!seats.length) return '';
  const byRow: Record<string, number[]> = {};
  for (const s of seats) {
    const m = s.match(/^([A-Za-z]+)(\d+)$/); if (!m) continue;
    (byRow[m[1]] ||= []).push(Number(m[2]));
  }
  return Object.entries(byRow).map(([row, nums]) => {
    nums.sort((a, b) => a - b);
    return `${row}${nums[0]}${nums.length > 1 ? '–' + row + nums[nums.length - 1] : ''}`;
  }).join(', ');
}

async function upsertSeen(watcher_id: string, s: Session, theatreId: number, sig: string, buyUrl = '') {
  await svc().from('showtimes_seen').upsert({
    watcher_id, showtime_id: s.showtimeId, theatre_id: theatreId,
    starts_at: s.startDateTimeUtc, format: s.experienceTypes.join(', '),
    last_signature: sig, seats_remaining: s.seatsRemaining, buy_url: buyUrl, updated_at: new Date().toISOString(),
  }, { onConflict: 'watcher_id,showtime_id' });
}

async function purgePast(watcher_id: string) {
  try { await svc().from('showtimes_seen').delete().eq('watcher_id', watcher_id).lt('starts_at', new Date().toISOString()); } catch {}
}

// select due watchers and poll them, updating next_poll_at
export async function runDueWatchers(limit = 25): Promise<{ polled: number }> {
  const db = svc();
  const { data: due } = await db.from('watchers').select('*')
    .in('status', ['active', 'waiting_schedule']).lte('next_poll_at', new Date().toISOString()).limit(limit);
  let polled = 0;
  for (const w of (due || []) as Watcher[]) {
    try {
      const { interval } = await pollWatcher(w);
      await db.from('watchers').update({
        next_poll_at: new Date(Date.now() + interval * 1000).toISOString(), poll_interval_sec: interval,
      }).eq('id', w.id);
    } catch (e) {
      await log(w.id, 'poll_error', (e as Error).message);
      await db.from('watchers').update({ next_poll_at: new Date(Date.now() + 600e3).toISOString() }).eq('id', w.id);
    }
    polled++;
  }
  return { polled };
}

export { desiredDates, cadence, inTimeWindow };
