import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchSeats, matchSignature, sigPick, sigSeats, sigTier } from '../lib/match';
import { normalize } from '../lib/cineplex/seats';
import { mergeSessions, cineplexUrl } from '../lib/cineplex/catalog';
import { formatOk, effectiveRule, desiredDates, isExpired, inPreferredWindow, shouldAlert } from '../lib/watchers';
import { describeWatch, weekdaysLabel } from '../lib/describe';
import { parseWatch } from '../lib/watch-input';
import { esc, matchTelegram, matchEmail, digestTelegram, type AlertItem } from '../lib/notify/alerts';
import { monitoringState } from '../lib/health';
import type { Seat, SeatMap, Session, Watcher } from '../lib/types';

const W = (over: Partial<Watcher> = {}): Watcher => ({
  id: 'x', label: 'l', status: 'active', film_id: 1, movie_title: 'Avengers: Doomsday', poster_url: null,
  theatre_ids: [7130], theatre_names: ['Yonge-Dundas'], target_date: null, target_dates: null, date_range_start: null, date_range_end: null,
  weekdays: null, earliest_hour: null, latest_hour: null, format_filter: null, formats_all: null, formats_none: null, notify_on_reopen: false,
  rules: { rowLetters: [], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0 },
  channels: { email: true, telegram: true }, next_poll_at: '', poll_interval_sec: 900, snooze_until: null, created_at: '', ...over,
});

// ---- formats: exact tags, never substrings ----
test('IMAX 70mm watch never matches digital IMAX, and vice versa', () => {
  const w70 = W({ formats_all: ['IMAX 70mm'] });
  assert.equal(formatOk(w70, ['IMAX']), false);
  assert.equal(formatOk(w70, ['IMAX 70mm']), true);
  const wDigital = W({ formats_all: ['IMAX'] });
  assert.equal(formatOk(wDigital, ['IMAX 70mm']), false); // no substring match
  assert.equal(formatOk(wDigital, ['imax']), true);        // case-insensitive equality
});

test('UltraAVX 2D: requires every tag, excludes 3D, ignores the D-BOX seating area', () => {
  const w = W({ formats_all: ['UltraAVX', 'Dolby Atmos', 'Laser Projection'], formats_none: ['3D'] });
  assert.equal(formatOk(w, ['UltraAVX', 'D-BOX', 'Dolby Atmos', 'Laser Projection']), true);
  assert.equal(formatOk(w, ['UltraAVX', '3D', 'Dolby Atmos', 'Laser Projection']), false);
  assert.equal(formatOk(w, ['UltraAVX', 'Dolby Atmos']), false);
  assert.equal(formatOk(w, ['VIP 19+']), false);
});

test('excluding D-BOX keeps the showing but restricts to standard seats', () => {
  const w = W({ formats_none: ['D-BOX'] });
  assert.equal(formatOk(w, ['UltraAVX', 'D-BOX']), true);
  assert.equal(effectiveRule(w).seatType, 'standard');
  assert.equal(effectiveRule(W({ formats_all: ['D-BOX'] })).seatType, 'dbox');
});

// ---- sessions: Cineplex lists one showtime per seating area ----
test('mergeSessions collapses the D-BOX/standard duplicates into one showtime', () => {
  const s = (tags: string[], url: string): Session => ({ showtimeId: 444580, startDateTime: '2026-12-18T15:20:00', startDateTimeUtc: '2026-12-18T20:20:00Z',
    experienceTypes: tags, seatsRemaining: 116, isSoldOut: false, isReservedSeating: true, isEnabledOnline: true, isInThePast: false, buyUrl: url });
  const out = mergeSessions([
    s(['UltraAVX', 'D-BOX', 'Dolby Atmos'], 'https://x/deeplink?s=444580&a=0000000004'),
    s(['UltraAVX', 'Dolby Atmos'], 'https://x/deeplink?s=444580&a=0000000001'),
  ]);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].experienceTypes, ['UltraAVX', 'D-BOX', 'Dolby Atmos']);
  assert.equal(out[0].buyUrl, 'https://x/deeplink?s=444580&a=0000000001', 'standard-area booking link wins');
});

// ---- geometry: real layout shape from Yonge-Dundas AVX #7 ----
function avx7(occupied: Set<string> = new Set()) {
  const rows: { label: string; number: number; from: number; to: number }[] = [
    { label: 'A', number: 1, from: 3, to: 28 }, { label: 'F', number: 6, from: 2, to: 29 }, { label: 'G', number: 7, from: 4, to: 28 },
    { label: 'K', number: 12, from: 5, to: 26 }, { label: 'L', number: 13, from: 5, to: 26 }, { label: 'P', number: 17, from: 1, to: 30 },
  ];
  const std = { left: 0, top: 0, rows: rows.map((r) => ({ label: r.label, number: r.number,
    seats: Array.from({ length: r.to - r.from + 1 }, (_, i) => { const col = r.from + i; const num = r.to - col + 1;
      return { id: `${r.label}_${col}`, column: col, label: `${r.label}${num}`, type: 'Standard' }; }) })) };
  const dbox = { left: 9, top: 9, rows: [{ label: 'H', number: 0, seats: Array.from({ length: 10 }, (_, i) => ({ id: `H_${i}`, column: i, label: `H${10 - i}`, type: 'Standard' })) }] };
  const all = [...std.rows, ...dbox.rows].flatMap((r) => r.seats.map((s) => s.id));
  const avail = { seatAvailabilities: Object.fromEntries(all.map((id) => [id, occupied.has(id) ? 'Occupied' : 'Available'])) };
  return normalize({ standardSeats: std, dboxSeats: dbox }, avail);
}

test('normalize orders rows physically: the D-BOX row H sits between G and K, not after P', () => {
  const map = avx7();
  assert.deepEqual(map.map((r) => r.row), ['A', 'F', 'G', 'H', 'K', 'L', 'P']);
  assert.equal(map[3].seats[0].type, 'D-BOX');
  assert.equal(map[3].seats[0].x, 9); // area.left offset applied
});

test('one seat, centred, two-thirds back: ideal pick is in row K/L near the middle', () => {
  const m = matchSeats(avx7(), { rowLetters: [], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0, seatType: 'standard', centered: true, depth: 0.67 });
  assert.equal(m.hasMatch, true);
  assert.equal(m.pick?.tier, 'ideal');
  assert.match(m.pick!.row, /^[KL]$/);
  assert.match(m.pick!.reason, /1 seat in row [KL], centred, at your ideal distance/);
  assert.ok(m.matchedSeats.every((s) => !s.startsWith('H'))); // D-BOX seats excluded by seatType standard
});

test('when only side seats far forward remain, the match is acceptable — never ideal', () => {
  const occ = new Set(avx7().flatMap((r) => r.seats).filter((s) => !(s.row === 'A' && (s.x ?? 0) <= 4)).map((s) => s.id));
  const m = matchSeats(avx7(occ), { rowLetters: [], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0, depth: 0.67 });
  assert.equal(m.hasMatch, true);
  assert.equal(m.pick?.tier, 'acceptable');
});

test('a high preference never overrides a hard constraint (centred band)', () => {
  const occ = new Set(avx7().flatMap((r) => r.seats).filter((s) => !(s.row === 'K' && s.x === 5)).map((s) => s.id));
  const m = matchSeats(avx7(occ), { rowLetters: ['K'], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0, centered: true, depth: 0.67 });
  assert.equal(m.hasMatch, false); // K seat at the far edge is the right depth but fails "centred"
});

test('adjacency follows physical columns: an aisle gap splits consecutively-numbered seats', () => {
  const seat = (num: number, x: number): Seat => ({ row: 'E', num, col: x, x, y: 0, id: `e${num}`, status: 'Available', type: 'Standard' });
  const map: SeatMap = [{ row: 'E', seats: [seat(1, 1), seat(2, 2), seat(3, 4), seat(4, 5)] }]; // aisle between 2 and 3
  const m = matchSeats(map, { rowLetters: ['E'], seatMin: 1, seatMax: 9, minContiguous: 3, excludeSideSeats: 0 });
  assert.equal(m.hasMatch, false);
  assert.equal(matchSeats(map, { rowLetters: ['E'], seatMin: 1, seatMax: 9, minContiguous: 2, excludeSideSeats: 0 }).matchedSeats.length, 4);
});

test('signature carries the tier and stays parseable; legacy signatures still read', () => {
  const m = matchSeats(avx7(), { rowLetters: ['K'], seatMin: 10, seatMax: 11, minContiguous: 1, excludeSideSeats: 0 });
  const sig = matchSignature(m);
  assert.match(sig, /^(ideal|great|acceptable)\|K1[01]\|K10,K11$/);
  assert.deepEqual(sigSeats(sig), ['K10', 'K11']);
  assert.equal(sigPick(sig).length, 1);
  assert.deepEqual(sigSeats('great|K10'), ['K10']);
  assert.deepEqual(sigSeats('J5,J6'), ['J5', 'J6']);
  assert.equal(sigTier('J5,J6'), 'acceptable');
  assert.equal(sigTier(''), null);
});

// ---- dates ----
const pub = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-31'];
test('"from Dec 17" is open-ended: includes every later published date and never expires', () => {
  const w = W({ date_range_start: '2026-12-17' });
  assert.deepEqual(desiredDates(w, pub), ['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-31']);
  assert.equal(isExpired(w, '2027-03-01'), false);
  assert.equal(isExpired(W({ date_range_start: '2026-12-17', date_range_end: '2026-12-20' }), '2026-12-21'), true);
});

// ---- time preference ----
test('preferred window is soft: evenings preferred, inclusive bounds', () => {
  const r = { rowLetters: [], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0, preferFromHour: 17 };
  assert.equal(inPreferredWindow(r, '2026-12-18T19:10:00'), true);
  assert.equal(inPreferredWindow(r, '2026-12-18T17:00:00'), true);
  assert.equal(inPreferredWindow(r, '2026-12-18T15:20:00'), false);
});

// ---- dedupe / repeat policy ----
const now = Date.parse('2026-12-01T12:00:00Z');
const ago = (min: number) => new Date(now - min * 60e3).toISOString();
test('alerts on no-match → match, not on unchanged availability', () => {
  assert.equal(shouldAlert({ prevSig: '', sig: 'great|K10', prevSeats: 40, notifiedAt: null, reopenOnly: false, now }), 'alert');
  assert.equal(shouldAlert({ prevSig: 'great|K10', sig: 'great|K10,K11', prevSeats: 40, notifiedAt: ago(120), reopenOnly: false, now }), 'no');
  assert.equal(shouldAlert({ prevSig: '', sig: '', prevSeats: 40, notifiedAt: null, reopenOnly: false, now }), 'no');
});
test('better seats re-alert (acceptable → ideal), worse never do', () => {
  assert.equal(shouldAlert({ prevSig: 'acceptable|A3', sig: 'ideal|K10', prevSeats: 5, notifiedAt: ago(45), reopenOnly: false, now }), 'alert');
  assert.equal(shouldAlert({ prevSig: 'ideal|K10', sig: 'acceptable|A3', prevSeats: 5, notifiedAt: ago(45), reopenOnly: false, now }), 'no');
});
test('seats gone then back: re-alert only after the 30-minute window (no flap storms)', () => {
  assert.equal(shouldAlert({ prevSig: '', sig: 'ideal|K10', prevSeats: 3, notifiedAt: ago(5), reopenOnly: false, now }), 'wait');
  assert.equal(shouldAlert({ prevSig: '', sig: 'ideal|K10', prevSeats: 3, notifiedAt: ago(31), reopenOnly: false, now }), 'alert');
});
test('an upgrade inside the 30-minute window is held (wait), not dropped', () => {
  assert.equal(shouldAlert({ prevSig: 'acceptable|A3', sig: 'ideal|K10', prevSeats: 5, notifiedAt: ago(10), reopenOnly: false, now }), 'wait');
});
test('reopen-only waits for a sell-out first', () => {
  assert.equal(shouldAlert({ prevSig: '', sig: 'ideal|K10', prevSeats: 12, notifiedAt: null, reopenOnly: true, now }), 'no');
  assert.equal(shouldAlert({ prevSig: '', sig: 'ideal|K10', prevSeats: 0, notifiedAt: null, reopenOnly: true, now }), 'alert');
});

// ---- summary ----
test('describeWatch reads like a sentence a person would write', () => {
  const s = describeWatch(W({ formats_all: ['UltraAVX', 'Dolby Atmos'], formats_none: ['3D'], date_range_start: '2026-12-17',
    rules: { rowLetters: [], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0, centered: true, depth: 0.67, preferFromHour: 17, offPeakMinTier: 'ideal' } }));
  assert.equal(s, 'Any 1 seat, centred, about two-thirds back for Avengers: Doomsday in UltraAVX + Dolby Atmos, not 3D · at Yonge-Dundas · from Thu, Dec 17 · prefers showings from 5 PM; other times only for ideal seats');
  assert.equal(weekdaysLabel([5, 6, 0]), 'Fri–Sun');
  assert.equal(weekdaysLabel([1, 3]), 'Mon, Wed');
});

// ---- input validation (trust boundary) ----
test('parseWatch rejects bad input and normalises good input', () => {
  assert.throws(() => parseWatch({ theatre_ids: [1], rules: {} }), /film_id/);
  assert.throws(() => parseWatch({ film_id: 1, theatre_ids: [], rules: {} }), /theatres/);
  assert.throws(() => parseWatch({ film_id: 1, theatre_ids: [1], rules: { minContiguous: 0 } }), /together/);
  assert.throws(() => parseWatch({ film_id: 1, theatre_ids: [1], rules: {}, date_range_start: '2026-12-20', date_range_end: '2026-12-01' }), /before/);
  const ok = parseWatch({ film_id: '34362', theatre_ids: [7130], theatre_names: ['Yonge-Dundas'], movie_title: 'X', poster_url: 'javascript:alert(1)',
    rules: { rowLetters: ['k', 'bad!'], minContiguous: 1, depth: 0.67, preferFromHour: 17, offPeakMinTier: 'ideal' }, weekdays: [0, 1, 2, 3, 4, 5, 6] });
  assert.equal(ok.film_id, 34362);
  assert.equal(ok.poster_url, null);
  assert.equal(ok.weekdays, null); // all seven days = no filter
  assert.deepEqual((ok.rules as { rowLetters: string[] }).rowLetters, ['K']);
  assert.throws(() => parseWatch({ status: 'waiting_schedule' }, true), /status/);
});

// ---- notifications ----
const item: AlertItem = { movie: 'A <b>bad</b> & title', theatre: 'Yonge-Dundas', day: 'Fri, Dec 18', time: '7:10 PM', format: 'UltraAVX',
  seats: 'K11', moreSeats: 3, tier: 'ideal', reason: '1 seat in row K, centred, at your ideal distance',
  buyUrl: 'https://www.cineplex.com/en-Mobile/ticketing/preview?theatreId=7130&showtimeId=1', verifiedAt: '2026-12-01T17:00:00Z' };
test('alerts carry date, time, seats, honest price + hold notes, and escape provider text', () => {
  const t = matchTelegram(item);
  for (const s of ['Fri, Dec 18', '7:10 PM', 'K11', '+3 more', 'Price shown at checkout', 'Not held']) assert.ok(t.includes(s), s);
  assert.ok(t.includes('A &lt;b&gt;bad&lt;/b&gt; &amp; title'));
  const e = matchEmail({ ...item, buyUrl: 'javascript:alert(1)' });
  assert.ok(!e.includes('javascript:'));
  assert.ok(e.includes('doesn’t hold seats'));
  assert.equal(esc('"x"'), '&quot;x&quot;');
});
test('digest lists best seats first and caps its length', () => {
  const many = Array.from({ length: 11 }, (_, i) => ({ ...item, movie: 'M', time: `${i}:00 PM`, tier: (i === 7 ? 'ideal' : 'acceptable') as AlertItem['tier'] }));
  const t = digestTelegram('M', many, 'https://app');
  assert.ok(t.indexOf('7:00 PM') < t.indexOf('0:00 PM'));
  assert.ok(t.includes('and 3 more'));
});

// ---- health ----
test('monitoring freshness: never / ok / stale', () => {
  assert.equal(monitoringState(null), 'never');
  assert.equal(monitoringState(90), 'ok');
  assert.equal(monitoringState(25 * 60), 'stale');
});

test('booking links: only https Cineplex hosts survive', () => {
  assert.equal(cineplexUrl('https://www.cineplex.com/en-Mobile/ticketing/preview?theatreId=7130&showtimeId=1'), 'https://www.cineplex.com/en-Mobile/ticketing/preview?theatreId=7130&showtimeId=1');
  assert.equal(cineplexUrl('https://apis.cineplex.com/prod/x'), 'https://apis.cineplex.com/prod/x');
  for (const bad of ['javascript:alert(1)', 'http://www.cineplex.com/', 'https://cineplex.com.evil.io/', 'https://evilcineplex.com/', '', null]) assert.equal(cineplexUrl(bad), '');
});
