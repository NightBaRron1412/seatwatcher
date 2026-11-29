import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parseSeatLabel } from '../lib/cineplex/seats';
import { summarize, desiredDates, cadence, inTimeWindow, isExpired, formatOk } from '../lib/watchers';
import { inQuietHours } from '../lib/config';
import type { Session, Watcher } from '../lib/types';

test('parseSeatLabel handles single + double letters and zero-pad', () => {
  assert.deepEqual(parseSeatLabel('J5'), { row: 'J', num: 5 });
  assert.deepEqual(parseSeatLabel('CC12'), { row: 'CC', num: 12 });
  assert.deepEqual(parseSeatLabel('A03'), { row: 'A', num: 3 });
  assert.equal(parseSeatLabel(''), null);
  assert.equal(parseSeatLabel('aisle'), null);
});

test('normalize joins layout with availability and sorts by column', () => {
  const layout = {
    standardSeats: { rows: [{ seats: [
      { id: '1_1_3', column: 3, label: 'A2', type: 'Standard' },
      { id: '1_1_2', column: 2, label: 'A1', type: 'Standard' },
    ] }] },
  };
  const avail = { seatAvailabilities: { '1_1_2': 'Available', '1_1_3': 'Sold' } };
  const map = normalize(layout, avail);
  assert.equal(map.length, 1);
  assert.equal(map[0].row, 'A');
  assert.deepEqual(map[0].seats.map((s) => [s.num, s.status]), [[1, 'Available'], [2, 'Sold']]);
});

test('summarize compresses contiguous ranges per row', () => {
  assert.equal(summarize(['J5', 'J6', 'J7']), 'J5–J7');
  assert.equal(summarize(['J5']), 'J5');
  assert.equal(summarize(['G3', 'G4', 'H5']), 'G3–G4, H5');
  assert.equal(summarize([]), '');
});

const baseWatcher = (over: Partial<Watcher>): Watcher => ({
  id: 'x', label: 'l', status: 'active', film_id: 1, movie_title: 'm', poster_url: null,
  theatre_ids: [1], theatre_names: ['t'], target_date: null, target_dates: null, date_range_start: null, date_range_end: null,
  weekdays: null, earliest_hour: null, latest_hour: null, format_filter: null, formats_all: null, formats_none: null, notify_on_reopen: false,
  rules: { rowLetters: ['A'], seatMin: 1, seatMax: 9, minContiguous: 1, excludeSideSeats: 0 },
  channels: { email: true, telegram: true }, next_poll_at: '', poll_interval_sec: 900, snooze_until: null, created_at: '', ...over,
});
// 2026-08-01 is a Saturday; 08-02 Sun; 08-03 Mon ... 08-08 Sat
const published = ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];

test('desiredDates: specific date only when published', () => {
  assert.deepEqual(desiredDates(baseWatcher({ target_date: '2026-08-03' }), published), ['2026-08-03']);
  assert.deepEqual(desiredDates(baseWatcher({ target_date: '2026-12-25' }), published), []); // not yet published -> Phase A
});

test('desiredDates: range intersects published', () => {
  const w = baseWatcher({ date_range_start: '2026-08-02', date_range_end: '2026-08-04' });
  assert.deepEqual(desiredDates(w, published), ['2026-08-02', '2026-08-03', '2026-08-04']);
});

test('desiredDates: any-day is capped to 7', () => {
  assert.equal(desiredDates(baseWatcher({}), published).length, 7);
});

test('desiredDates: multi-pick specific days, published only', () => {
  const w = baseWatcher({ target_dates: ['2026-08-02', '2026-08-05', '2026-12-25'] });
  assert.deepEqual(desiredDates(w, published), ['2026-08-02', '2026-08-05']);
});

test('desiredDates: weekday filter keeps only Saturdays (Sat=6)', () => {
  const w = baseWatcher({ weekdays: [6] }); // any day, Saturdays only
  assert.deepEqual(desiredDates(w, published), ['2026-08-01', '2026-08-08']);
});

test('desiredDates: weekday filter composes with range', () => {
  const w = baseWatcher({ date_range_start: '2026-08-01', date_range_end: '2026-08-08', weekdays: [0, 6] }); // Sat+Sun
  assert.deepEqual(desiredDates(w, published), ['2026-08-01', '2026-08-02', '2026-08-08']);
});

test('isExpired: fixed date in the past is done; future/any-day is not', () => {
  const today = '2026-08-10';
  assert.equal(isExpired(baseWatcher({ target_date: '2026-08-01' }), today), true);
  assert.equal(isExpired(baseWatcher({ target_dates: ['2026-08-02', '2026-08-05'] }), today), true);
  assert.equal(isExpired(baseWatcher({ target_dates: ['2026-08-02', '2026-08-20'] }), today), false); // one still future
  assert.equal(isExpired(baseWatcher({ date_range_start: '2026-08-01', date_range_end: '2026-08-09' }), today), true);
  assert.equal(isExpired(baseWatcher({ date_range_end: '2026-08-15' }), today), false);
  assert.equal(isExpired(baseWatcher({}), today), false); // any day never expires
});

test('formatOk: must include all, exclude none (D-BOX + Dolby, no 3D)', () => {
  const w = baseWatcher({ formats_all: ['D-BOX', 'Dolby Atmos', 'UltraAVX'], formats_none: ['3D'] });
  assert.equal(formatOk(w, ['UltraAVX', 'D-BOX', 'Dolby Atmos']), true);   // exact target
  assert.equal(formatOk(w, ['UltraAVX', '3D', 'D-BOX', 'Dolby Atmos']), false); // has 3D -> excluded
  assert.equal(formatOk(w, ['UltraAVX', 'Dolby Atmos']), false);           // missing D-BOX
  assert.equal(formatOk(w, ['Regular']), false);
});

test('formatOk: a partial label no longer matches (no substring widening)', () => {
  assert.equal(formatOk(baseWatcher({ formats_all: ['Dolby'] }), ['Dolby Atmos']), false);
});

test('formatOk: legacy single format_filter still works; empty = any', () => {
  assert.equal(formatOk(baseWatcher({ format_filter: '70mm' }), ['IMAX', '70mm']), true);
  assert.equal(formatOk(baseWatcher({ format_filter: '70mm' }), ['Regular']), false);
  assert.equal(formatOk(baseWatcher({}), ['Regular']), true); // no filter = any
});

test('inQuietHours: normal and midnight-wrapping windows', () => {
  assert.equal(inQuietHours({ start: 1, end: 8 }, 3), true);
  assert.equal(inQuietHours({ start: 1, end: 8 }, 8), false);   // end exclusive
  assert.equal(inQuietHours({ start: 1, end: 8 }, 12), false);
  assert.equal(inQuietHours({ start: 23, end: 6 }, 2), true);   // wraps midnight
  assert.equal(inQuietHours({ start: 23, end: 6 }, 23), true);
  assert.equal(inQuietHours({ start: 23, end: 6 }, 9), false);
  assert.equal(inQuietHours(null, 3), false);
});

test('inTimeWindow: earliest/latest hour on ET wall-clock', () => {
  const w = baseWatcher({ earliest_hour: 17, latest_hour: 22 });
  assert.equal(inTimeWindow(w, '2026-08-01T19:30:00'), true);
  assert.equal(inTimeWindow(w, '2026-08-01T12:00:00'), false);
  assert.equal(inTimeWindow(w, '2026-08-01T23:00:00'), false);
});

const sess = (utcOffsetMs: number, seatsRemaining = 100): Session => ({
  showtimeId: 1, startDateTime: '', startDateTimeUtc: new Date(Date.now() + utcOffsetMs).toISOString(),
  experienceTypes: [], seatsRemaining, isSoldOut: false, isReservedSeating: true, isEnabledOnline: true, isInThePast: false, buyUrl: '',
});

test('cadence: fast near showtime, slow when far', () => {
  assert.equal(cadence([sess(60 * 60e3)]), 60);          // 1h away -> 60s
  assert.equal(cadence([sess(10 * 3600e3)]), 300);        // 10h away -> 300s
  assert.equal(cadence([sess(48 * 3600e3)]), 900);        // 2 days -> 900s
  assert.equal(cadence([sess(48 * 3600e3, 5)]), 60);      // near sold out -> 60s
});
