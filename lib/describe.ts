// Human-readable watch summary, shared by the editor's review line and the watch list.
// e.g. "2 seats together, centred, about two-thirds back · Avengers: Doomsday in UltraAVX + Dolby Atmos, not 3D
//       · at Yonge-Dundas · from Thu, Dec 17 · evenings preferred; other times only for ideal seats"
import type { SeatRule, Watcher } from './types';

type W = Pick<Watcher, 'movie_title' | 'theatre_names' | 'theatre_ids' | 'target_dates' | 'target_date' | 'date_range_start' |
  'date_range_end' | 'weekdays' | 'earliest_hour' | 'latest_hour' | 'formats_all' | 'formats_none' | 'format_filter' | 'notify_on_reopen'> & { rules: SeatRule };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const hourLabel = (h: number) => `${((h + 11) % 12) + 1} ${h < 12 ? 'AM' : 'PM'}`;
export const dayLabel = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function depthLabel(d: number): string {
  if (d < 0.25) return 'near the front';
  if (d < 0.45) return 'about a third back';
  if (d < 0.58) return 'mid-auditorium';
  if (d < 0.78) return 'about two-thirds back';
  return 'near the back';
}

export function weekdaysLabel(wd: number[]): string {
  const s = [...wd].sort((a, b) => a - b);
  if (s.join() === '1,2,3,4,5') return 'weekdays';
  if (s.join() === '0,6') return 'weekends';
  if (s.join() === '0,5,6') return 'Fri–Sun';
  const contiguous = s.length > 2 && s.every((d, i) => i === 0 || d === s[i - 1] + 1);
  return contiguous ? `${DAYS[s[0]]}–${DAYS[s[s.length - 1]]}` : s.map((d) => DAYS[d]).join(', ');
}

export function seatsPhrase(r: SeatRule): string {
  const n = r.minContiguous || 1;
  const parts = [n === 1 ? 'Any 1 seat' : `${n} seats together`];
  if (r.centered) parts.push('centred');
  if (r.depth != null) parts.push(depthLabel(r.depth));
  if (r.rowLetters?.length) parts.push(r.rowLetters.length === 1 ? `row ${r.rowLetters[0]}` : `rows ${r.rowLetters[0]}–${r.rowLetters[r.rowLetters.length - 1]}`);
  if (r.seatType === 'dbox') parts.push('D-BOX');
  return parts.join(', ');
}

export function whenPhrase(w: W): string {
  const out: string[] = [];
  if (w.target_dates?.length) out.push(w.target_dates.length <= 3 ? w.target_dates.map(dayLabel).join(', ') : `${w.target_dates.length} chosen days`);
  else if (w.date_range_start && w.date_range_end) out.push(`${dayLabel(w.date_range_start)} – ${dayLabel(w.date_range_end)}`);
  else if (w.date_range_start) out.push(`from ${dayLabel(w.date_range_start)}`);
  else if (w.date_range_end) out.push(`until ${dayLabel(w.date_range_end)}`);
  else if (w.target_date) out.push(dayLabel(w.target_date));
  else out.push('any upcoming day');
  if (w.weekdays?.length) out.push(weekdaysLabel(w.weekdays));
  const e = w.earliest_hour, l = w.latest_hour;
  if (e != null && l != null) out.push(`${hourLabel(e)}–${hourLabel(l)} starts`);
  else if (e != null) out.push(`starting ${hourLabel(e)} or later`);
  else if (l != null) out.push(`starting by ${hourLabel(l)}`);
  return out.join(', ');
}

export function formatPhrase(w: Pick<W, 'formats_all' | 'formats_none' | 'format_filter'>): string {
  const all = w.formats_all?.length ? w.formats_all : w.format_filter ? [w.format_filter] : [];
  const none = w.formats_none || [];
  const s = all.length ? all.join(' + ') : 'any format';
  return none.length ? `${s}, not ${none.join(' or ')}` : s;
}

export function preferencePhrase(r: SeatRule): string | null {
  if (r.preferFromHour == null && r.preferToHour == null) return null;
  const f = r.preferFromHour, t = r.preferToHour;
  const win = f != null && t != null ? `${hourLabel(f)}–${hourLabel(t)}` : f != null ? `from ${hourLabel(f)}` : `until ${hourLabel(t!)}`;
  const tier = r.offPeakMinTier ?? 'acceptable';
  return tier === 'acceptable' ? `prefers showings ${win}` : `prefers showings ${win}; other times only for ${tier} seats`;
}

export function describeWatch(w: W): string {
  const theatres = w.theatre_names?.length === 1 ? w.theatre_names[0] : `any of ${w.theatre_ids.length} theatres`;
  const bits = [
    `${seatsPhrase(w.rules)} for ${w.movie_title} in ${formatPhrase(w)}`,
    `at ${theatres}`,
    whenPhrase(w),
  ];
  const pref = preferencePhrase(w.rules);
  if (pref) bits.push(pref);
  if (w.notify_on_reopen) bits.push('only after a sell-out reopens');
  return bits.join(' · ');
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
