// Trust boundary for watch create/edit: coerce + validate the request body into DB columns.
import type { MatchTier, SeatRule } from './types';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const int = (v: unknown, lo: number, hi: number): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};
const strs = (v: unknown, max = 20): string[] | null => {
  if (v == null) return null;
  if (!Array.isArray(v)) throw new Error('expected a list');
  const out = v.map((x) => String(x).trim()).filter(Boolean).slice(0, max);
  return out.length ? out : null;
};
const hour = (v: unknown, name: string): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const h = int(v, 0, 23);
  if (h === null) throw new Error(`${name} must be an hour 0–23`);
  return h;
};
const date = (v: unknown, name: string): string | null => {
  if (!v) return null;
  if (typeof v !== 'string' || !DATE.test(v)) throw new Error(`${name} must be YYYY-MM-DD`);
  return v;
};
const TIERS: MatchTier[] = ['ideal', 'great', 'acceptable'];

export function parseRules(r: unknown): SeatRule {
  if (!r || typeof r !== 'object') throw new Error('rules required');
  const o = r as Record<string, unknown>;
  const need = int(o.minContiguous ?? 1, 1, 12);
  if (need === null) throw new Error('seats together must be 1–12');
  const rule: SeatRule = {
    rowLetters: (strs(o.rowLetters, 60) || []).map((x) => x.toUpperCase()).filter((x) => /^[A-Z]{1,3}$/.test(x)),
    seatMin: int(o.seatMin ?? 1, 1, 999) ?? 1,
    seatMax: int(o.seatMax ?? 999, 1, 999) ?? 999,
    minContiguous: need,
    excludeSideSeats: int(o.excludeSideSeats ?? 0, 0, 20) ?? 0,
    seatType: o.seatType === 'dbox' || o.seatType === 'standard' ? o.seatType : 'any',
    centered: !!o.centered,
  };
  if (rule.seatMin > rule.seatMax) throw new Error('seat range is reversed');
  if (o.depth != null && o.depth !== '') {
    const d = Number(o.depth);
    if (!(d >= 0 && d <= 1)) throw new Error('depth must be between 0 and 1');
    rule.depth = d;
  }
  const pf = hour(o.preferFromHour, 'preferred start'), pt = hour(o.preferToHour, 'preferred end');
  if (pf != null) rule.preferFromHour = pf;
  if (pt != null) rule.preferToHour = pt;
  if (o.offPeakMinTier != null) {
    if (!TIERS.includes(o.offPeakMinTier as MatchTier)) throw new Error('invalid off-peak tier');
    rule.offPeakMinTier = o.offPeakMinTier as MatchTier;
  }
  if (o.notifyNewShowtimes) rule.notifyNewShowtimes = true;
  return rule;
}

// Partial = PATCH (only keys present are validated/returned).
export function parseWatch(b: Record<string, unknown>, partial = false): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const has = (k: string) => k in b;
  if (!partial || has('film_id')) {
    const id = int(b.film_id, 1, 1e9);
    if (id === null) throw new Error('film_id required');
    out.film_id = id;
  }
  if (!partial || has('theatre_ids')) {
    const ids = Array.isArray(b.theatre_ids) ? b.theatre_ids.map((x) => int(x, 1, 1e9)) : [];
    if (!ids.length || ids.some((x) => x === null) || ids.length > 12) throw new Error('pick 1–12 theatres');
    out.theatre_ids = ids;
    out.theatre_names = (strs(b.theatre_names, 12) || []).map((x) => x.slice(0, 120));
  }
  if (!partial || has('rules')) out.rules = parseRules(b.rules);
  for (const k of ['movie_title', 'label'] as const) if (!partial || has(k)) out[k] = String(b[k] ?? b.movie_title ?? '').slice(0, 200);
  if (!partial || has('poster_url')) {
    const u = b.poster_url;
    out.poster_url = typeof u === 'string' && /^https:\/\//.test(u) ? u : null;
  }
  if (!partial || has('target_dates')) {
    const ds = strs(b.target_dates, 60);
    if (ds && ds.some((d) => !DATE.test(d))) throw new Error('dates must be YYYY-MM-DD');
    out.target_dates = ds;
  }
  if (!partial || has('target_date')) out.target_date = date(b.target_date, 'date');
  if (!partial || has('date_range_start')) out.date_range_start = date(b.date_range_start, 'start date');
  if (!partial || has('date_range_end')) out.date_range_end = date(b.date_range_end, 'end date');
  if (out.date_range_start && out.date_range_end && (out.date_range_start as string) > (out.date_range_end as string))
    throw new Error('end date is before start date');
  if (!partial || has('weekdays')) {
    const wd = Array.isArray(b.weekdays) ? [...new Set(b.weekdays.map((x) => int(x, 0, 6)))] : [];
    if (wd.some((x) => x === null)) throw new Error('weekdays must be 0–6');
    out.weekdays = wd.length && wd.length < 7 ? wd : null;
  }
  if (!partial || has('earliest_hour')) out.earliest_hour = hour(b.earliest_hour, 'earliest showtime');
  if (!partial || has('latest_hour')) out.latest_hour = hour(b.latest_hour, 'latest showtime');
  if (!partial || has('format_filter')) out.format_filter = null; // legacy; superseded by formats_all
  if (!partial || has('formats_all')) out.formats_all = strs(b.formats_all);
  if (!partial || has('formats_none')) out.formats_none = strs(b.formats_none);
  if (!partial || has('notify_on_reopen')) out.notify_on_reopen = !!b.notify_on_reopen;
  if (!partial || has('channels')) {
    const c = (b.channels || {}) as Record<string, unknown>;
    out.channels = { email: c.email !== false, telegram: c.telegram !== false };
  }
  if (has('status')) {
    if (!['active', 'paused', 'done'].includes(String(b.status))) throw new Error('invalid status');
    out.status = b.status;
  }
  if (has('snooze_until')) {
    const s = b.snooze_until;
    if (s !== null && (typeof s !== 'string' || isNaN(Date.parse(s)))) throw new Error('invalid snooze');
    out.snooze_until = s;
  }
  return out;
}
