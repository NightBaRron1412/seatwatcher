# 🎟️ SeatWatcher

Watch Cineplex showtimes and get pinged (email + Telegram) the instant a seat matching
your **row + seat-number rules** opens up — across **multiple theatres**, and even for
**weeks that aren't published yet** (it waits and alerts you when the schedule drops).

Alert-only: every alert deep-links to Cineplex's seat picker so you buy in one tap. No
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
- **Health monitoring** (`/api/health`): flags a stale poller or an unreachable Cineplex API,
  alerts you (deduped), and sends a daily "still healthy" heartbeat — silence never looks like
  "no seats". Point UptimeRobot at `/api/health` for external liveness too.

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
6. `GET /api/test-alert?key=$CRON_SECRET` → confirm you receive the email + Telegram.
7. Create a watcher in the UI (unlock with `EDIT_KEY`).

## API
| Route | Purpose |
|---|---|
| `GET /api/poll` | cron: poll all due watchers (Bearer `CRON_SECRET`) |
| `GET /api/health[?watchdog=1]` | status JSON / cron watchdog + heartbeat |
| `GET/POST /api/watchers` · `PATCH/DELETE /api/watchers/[id]` | CRUD — **all need `x-edit-key`** (reads are private) |
| `POST /api/watchers/[id]/poll` | check one watcher now |
| `GET /api/watchers/[id]/status?live=1` | tracked showtimes + live seat-map preview (key-gated) |
| `GET /api/activity[?watcherId=]` | recent poll log (key-gated) |
| `POST /api/cineplex/seatmap` | normalized seat map (+ match) for a session |
| `GET /api/cineplex/sample-layout?theatreId=&filmId=` | real auditorium rows for the wizard |
| `GET /api/cineplex/{theatres,movies,dates}` | catalog proxies for the UI |
| `GET /api/test-alert` | fire a sample alert (`x-edit-key` or `?key=CRON_SECRET`) |
| `POST /api/telegram` | bot webhook (`/start`, `/list`, `/pause_all`, `/resume_all`) |

## Watch options
Date: **any day**, **pick specific days** (multi-select), or **date range** — each composable with a
**weekday filter** (e.g. every Sat, even for unpublished weeks) and an **earliest/latest showtime** window.
Seats: acceptable **rows** (seeded from the real auditorium), **seat-number range**, **min seats together**,
**skip N side seats**. Plus **format/experience** filter and **notify-only-on-reopen** (sell-out → free).
A fixed-date watcher auto-completes (`done`) once its last date passes.
