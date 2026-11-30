// Drives the real poll loop (pollWatcher) cycle by cycle against an in-memory DB and stubbed
// Cineplex/Telegram, to pin down the alert policy where storage and delivery interact.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { FakeDb } from './fake-db';

process.env.CINEPLEX_SUB_KEY = 'test-key';
process.env.TELEGRAM_BOT_TOKEN = 'tok';
process.env.TELEGRAM_CHAT_ID = '1';
process.env.EDIT_KEY = 'edit';
// imported after the env above: notify modules read their tokens at load time
let __setSvcForTests: typeof import('../lib/supabase').__setSvcForTests;
let pollWatcher: typeof import('../lib/watchers').pollWatcher;
let PATCH: typeof import('../app/api/watchers/[id]/route').PATCH;
let healthWatchdog: typeof import('../lib/health').healthWatchdog;
before(async () => {
  ({ __setSvcForTests } = await import('../lib/supabase'));
  ({ pollWatcher } = await import('../lib/watchers'));
  ({ PATCH } = await import('../app/api/watchers/[id]/route'));
  ({ healthWatchdog } = await import('../lib/health'));
});

// ---- stubbed world ----
const day = new Date(Date.now() + 3 * 86400e3).toISOString().slice(0, 10);
let db: FakeDb;
let telegramUp = true;
let sent: string[] = [];          // Telegram messages that were delivered
let available = new Set<string>(); // seat ids currently free
let sessions: { id: number; tags: string[]; hour: number }[] = [];

const layout = {
  standardSeats: {
    left: 0, top: 0,
    rows: 'ABCDE'.split('').map((row, i) => ({
      label: row, number: i + 1,
      seats: Array.from({ length: 10 }, (_, c) => ({ id: `${row}_${c + 1}`, column: c + 1, label: `${row}${10 - c}`, type: 'Standard' })),
    })),
  },
};

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  if (url.includes('api.telegram.org')) {
    if (!telegramUp) return json({ ok: false }, 502);
    sent.push(JSON.parse(String(init?.body)).text);
    return json({ ok: true });
  }
  if (url.includes('/movies/bookable')) return json([{ id: 1, name: 'Movie', isNowPlaying: true }]);
  if (url.includes('/dates/bookable')) return json([`${day}T00:00:00`]);
  if (url.includes('/showtimes')) return json([{ dates: [{ movies: [{ experiences: sessions.map((s) => ({
    experienceTypes: s.tags,
    sessions: [{ vistaSessionId: s.id, showStartDateTime: `${day}T${String(s.hour).padStart(2, '0')}:00:00`, showStartDateTimeUtc: `${day}T${String(s.hour + 5).padStart(2, '0')}:00:00Z`,
      seatsRemaining: available.size, isSoldOut: false, isReservedSeating: true, isShowtimeEnabledOnline: true, isInThePast: false, seatMapUrl: `https://www.cineplex.com/x?s=${s.id}` }],
  })) }] }] }]);
  if (url.includes('/seat-layout')) return json(layout);
  if (url.includes('/seat-availability')) return json({ seatAvailabilities: Object.fromEntries(layout.standardSeats.rows.flatMap((r) => r.seats.map((s) => [s.id, available.has(s.id) ? 'Available' : 'Occupied']))) });
  throw new Error('unexpected fetch ' + url);
}) as typeof fetch;

const W = (over: Record<string, unknown> = {}) => ({
  id: 'w1', label: 'M', status: 'active', film_id: 1, movie_title: 'Movie', poster_url: null, theatre_ids: [7130], theatre_names: ['Yonge-Dundas'],
  target_date: null, target_dates: null, date_range_start: day, date_range_end: null, weekdays: null, earliest_hour: null, latest_hour: null,
  format_filter: null, formats_all: null, formats_none: null, notify_on_reopen: false,
  rules: { rowLetters: [], seatMin: 1, seatMax: 999, minContiguous: 1, excludeSideSeats: 0, centered: true, depth: 0.75 },
  channels: { email: false, telegram: true }, next_poll_at: '', poll_interval_sec: 900, snooze_until: null, created_at: '', ...over,
});
const watcher = () => db.t('watchers').find((w) => w.id === 'w1') as never;
const cycle = async (quiet = false) => { db.tables.cpx_cache = []; await pollWatcher(watcher(), quiet); };
const seen = (id: number) => db.t('showtimes_seen').find((r) => r.showtime_id === id)!;

beforeEach(() => {
  db = new FakeDb(); __setSvcForTests(db);
  telegramUp = true; sent = []; available = new Set(); sessions = [{ id: 100, tags: ['UltraAVX'], hour: 19 }];
});

test('a failed alert is retried on the next cycle (seat count unchanged)', async () => {
  db.t('watchers').push(W());
  available = new Set(['D_5']);
  telegramUp = false;
  await cycle();
  assert.equal(sent.length, 0);
  assert.ok(db.t('poll_log').some((r) => r.outcome === 'notify_error'));
  assert.equal(seen(100).notified_at, undefined);
  telegramUp = true;
  await cycle();
  assert.equal(sent.length, 1, 'retried and delivered');
  assert.match(sent[0], /Ideal seats/);
  assert.ok(seen(100).notified_at);
});

test('better seats inside the 30-minute window alert once the window ends', async () => {
  db.t('watchers').push(W());
  available = new Set(['A_4']);                // centred but front row -> acceptable
  await cycle();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /Seats that fit your rules/);
  available = new Set(['A_4', 'D_5']);         // an ideal seat appears 10 min later
  await cycle();
  assert.equal(sent.length, 1, 'held during the window');
  assert.match(seen(100).last_signature, /^acceptable\|/, 'old signature kept so the upgrade is not forgotten');
  seen(100).notified_at = new Date(Date.now() - 31 * 60e3).toISOString(); // window passes
  await cycle();
  assert.equal(sent.length, 2);
  assert.match(sent[1], /Ideal seats/);
});

test('editing filters does not announce existing showings as new; a truly new one still alerts', async () => {
  db.t('watchers').push(W({ formats_none: ['3D'], rules: { ...W().rules, notifyNewShowtimes: true } }));
  sessions = [{ id: 100, tags: ['UltraAVX'], hour: 19 }, { id: 101, tags: ['UltraAVX', '3D'], hour: 19 }];
  await cycle();                               // seeds; no seats free, nothing to say
  assert.equal(sent.length, 0);
  const res = await PATCH(new NextRequest('https://x/api/watchers/w1', { method: 'PATCH', headers: { 'x-edit-key': 'edit' }, body: JSON.stringify({ formats_none: [] }) }),
    { params: Promise.resolve({ id: 'w1' }) });
  assert.equal(res.status, 200);
  await cycle();                               // 3D showing now fits, but it isn't new
  assert.equal(sent.length, 0, 'no fake "new screening" after an edit');
  sessions.push({ id: 102, tags: ['UltraAVX'], hour: 21 });
  await cycle();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /New screening/);
});

test('showtimes released during quiet hours are announced after quiet hours, not lost', async () => {
  db.t('watchers').push(W({ status: 'waiting_schedule' }));
  await cycle(true);
  assert.equal(sent.length, 0);
  assert.equal(watcher()['status' as never], 'waiting_schedule');
  await cycle(false);
  assert.match(sent[0], /Showtimes are out/);
  assert.equal(watcher()['status' as never], 'active');
});

test('a failed write is retried, so the next cycle does not announce the showing as new', async () => {
  db.t('watchers').push(W({ rules: { ...W().rules, notifyNewShowtimes: true } }));
  sessions = [{ id: 101, tags: ['UltraAVX'], hour: 21 }];
  db.t('poll_log').push({ watcher_id: 'w1', outcome: 'polled' }); // watch already seeded, 101 is genuinely new
  db.failUpserts = { showtimes_seen: 1 };      // the first showtimes_seen write (showing 100's update) fails once
  await cycle();                               // 101 is genuinely new -> one alert
  assert.equal(sent.filter((m) => /New screening/.test(m)).length, 1);
  assert.ok(db.t('showtimes_seen').some((r) => r.showtime_id === 101), 'row stored despite a failed first attempt');
  await cycle();
  assert.equal(sent.filter((m) => /New screening/.test(m)).length, 1, 'no repeat "new" alert next cycle');
});

test('watchdog: silent while healthy, one alert when broken, one note when recovered', async () => {
  db.t('watchers').push(W());
  const beat = (agoSec: number) => db.from('app_config').upsert({ key: 'last_poll_run', value: new Date(Date.now() - agoSec * 1000).toISOString() }, { onConflict: 'key' });
  await beat(30);
  await healthWatchdog();
  assert.equal(sent.length, 0, 'no daily "healthy" message');
  await beat(40 * 60);                         // checker stopped 40 min ago
  await healthWatchdog(); await healthWatchdog();
  assert.equal(sent.length, 1);
  assert.match(sent[0], /needs attention/);
  await beat(30);                              // checker back
  await healthWatchdog(); await healthWatchdog();
  assert.equal(sent.length, 2);
  assert.match(sent[1], /back to normal/);
});
