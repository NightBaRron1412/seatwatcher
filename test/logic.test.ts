import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parseSeatLabel } from '../lib/cineplex/seats';
import { summarize, desiredDates, cadence } from '../lib/watchers';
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
  theatre_ids: [1], theatre_names: ['t'], target_date: null, date_range_start: null, date_range_end: null,
  format_filter: null, rules: { rowLetters: ['A'], seatMin: 1, seatMax: 9, minContiguous: 1, excludeSideSeats: 0 },
  channels: { email: true, telegram: true }, next_poll_at: '', poll_interval_sec: 900, created_at: '', ...over,
});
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
