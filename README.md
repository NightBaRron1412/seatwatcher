# SeatWatcher

Watch Cineplex showtimes and get pinged (email + Telegram) the instant a seat matching
your **row + seat-number rules** opens up — across **multiple theatres**, and even for
**weeks that aren't published yet** (it waits and alerts you when the schedule drops).

Alert-only: every alert deep-links into Cineplex's checkout for that showing (`deeplinkUrl`; the `seatMapUrl` preview can't sell tickets). No
stored payment, no auto-purchase.

## How it works
- **Two-phase engine** (`lib/watchers.ts`):
  - *Phase A — waiting_schedule*: your date isn't bookable yet → polls `dates/bookable`
    until Cineplex publishes it, then alerts "schedule released" and starts watching.
  - *Phase B — active*: polls showtimes + seat maps, runs the rule engine, alerts on the
    false→true transition (a matching seat appeared).
- **Adaptive cadence**: ~15 min for far-off showtimes, ~1 min within 2 h of showtime or when
  near sold-out. The production external scheduler hits `/api/poll` every minute. Vercel Cron
  runs the daily watchdog declared in `vercel.json`; keep the external poll schedule enabled.
- **Cost-aware**: pre-filters on the free `seatsRemaining`, orders soonest-first, and caps
  seat-map fetches per cycle (`SEAT_FETCH_BUDGET`) so we never hammer Cineplex.
- **Health monitoring** (`/api/health`): reports monitoring (poller heartbeat), Cineplex reachability and alert
  delivery separately. A poller that has never run, or hasn't run for 20 min, is flagged even when no watches exist.
  The UI marks watches *not being checked* instead of showing them as healthy.
- **Reliability**: atomic poll lock (compare-and-set), 45 s run budget, most-overdue-first, per-watcher failure
  isolation, and Cineplex's per-area duplicate sessions merged so each showtime is processed once.

## Cineplex API (undocumented — see `REPORT.md` for the full endpoint table)
Base `https://apis.cineplex.com/prod`, header `Ocp-Apim-Subscription-Key`. Theatres, bookable
movies, bookable dates, showtimes (with `seatsRemaining`), seat-layout + seat-availability.
Isolated in `lib/cineplex/` so a drift only touches one folder; `scripts/capture.mjs` re-captures
endpoints from a live browser session if they change.

## Stack
Next.js 15 (App Router) · Supabase (Postgres) · Vercel (host + cron) · Resend (email) · Telegram bot.

## Env (`.env.local`, gitignored — see `.env.example`)
`CINEPLEX_SUB_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`,
`ALERT_EMAIL_FROM`, `ALERT_EMAIL_TO`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`,
`TELEGRAM_WEBHOOK_SECRET`, `EDIT_KEY`, `CRON_SECRET`, `APP_BASE_URL`.

## Local dev
```
npm i
npm test                 # unit tests (match engine, auth, normalize, dates, cadence)
npm run verify           # live end-to-end proof against Cineplex (no secrets)
npm run dev              # http://localhost:3200
```

## Deploy (runbook)
1. Supabase: create project, run `supabase/schema.sql` in the SQL editor.
2. Fill `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_CHAT_ID`).
3. Configure an external one-minute HTTPS schedule for `GET /api/poll` with
   `Authorization: Bearer <CRON_SECRET>`. Do not add a second poller while one is active.
4. `vercel --prod --scope <team> --yes` and set the same env vars in Vercel.
5. Set the Telegram webhook:
   `curl "https://api.telegram.org/bot$TOKEN/setWebhook?url=$APP_BASE_URL/api/telegram&secret_token=$TELEGRAM_WEBHOOK_SECRET"`
6. `curl -H "Authorization: Bearer $CRON_SECRET" $APP_BASE_URL/api/test-alert` → confirm you receive the email + Telegram.
7. Create a watcher in the UI (unlock with `EDIT_KEY`).

## API
| Route | Purpose |
|---|---|
| `GET /api/poll` | cron: poll all due watchers (Bearer `CRON_SECRET`) |
| `GET /api/health[?watchdog=1]` | status JSON / cron watchdog (messages only on breakage and recovery) |
| `GET/POST /api/watchers` · `PATCH/DELETE /api/watchers/[id]` | CRUD — **all need `x-edit-key`** (reads are private) |
| `POST /api/watchers/[id]/poll` | check one watcher now |
| `GET /api/watchers/[id]/status?live=1` | tracked showtimes + live seat-map preview (key-gated) |
| `GET /api/activity[?watcherId=]` | recent poll log (key-gated) |
| `POST /api/cineplex/seatmap` | normalized seat map (+ match) for a session |
| `GET /api/cineplex/sample-layout?theatreId=&filmId=` | real auditorium rows for the wizard |
| `GET /api/cineplex/{theatres,movies,dates}` | catalog proxies for the UI |
| `GET /api/test-alert` | fire a sample alert (`x-edit-key` or Bearer `CRON_SECRET`) |
| `POST /api/telegram` | bot webhook (`/start`, `/list`, `/pause_all`, `/resume_all`) |

## Watch options
- **Movie**: on sale now, or announced but not yet on sale (`/movies` catalog). The watch waits for showtimes, alerts when they're released, then watches seats.
- **Theatres**: any number; favourites are starred locally and listed first.
- **Format**: per tag, *Either / Required / Never*. Tags match **exactly** (case-insensitive): `IMAX` never matches `IMAX 70mm`.
  `D-BOX` is a seating area inside a showing, not a showing format, so it's enforced per seat.
- **When**: any day, *from a date* (open-ended), between dates, or specific days, plus weekday filter. Two kinds of time limit:
  a hard window (*only showings starting between…*) and a soft preferred window. Outside the preferred window, alerts fire
  only for seats at or above a chosen tier.
- **Seats**: group size (physically adjacent: aisles and gaps break a group), *centre only* (hard, middle half of the room),
  an ideal distance from the screen (soft), optional row limit, seat-number range, side trim, seat type. Accessible seats never match.

## Matching
Hard rules filter; soft preferences only rank. Each valid group of N seats is scored on centring and depth across the
whole auditorium (real grid geometry, including area offsets such as the D-BOX row), then labelled
**ideal / great / acceptable** with a plain-English reason ("1 seat in row K, centred, at your ideal distance").

## Alerts (dedupe policy)
Per showtime, alert when it goes **no match → match**, or when the best tier **improves**. Never alert for unchanged
availability. If seats vanish and come back, re-alert at most once per **30 min** (checkout holds make seats flap).
A change blocked by that window is held, not dropped: it alerts once the window ends. Editing a watch's filters
starts it over silently (no fake "new screening" alerts). More than 3 showtimes matching at once are sent as one digest, best seats first. Failed deliveries roll back and retry on
the next cycle. Showtime releases during quiet hours are announced right after them. Prices aren't included: Cineplex only exposes them inside a signed-in checkout session.
