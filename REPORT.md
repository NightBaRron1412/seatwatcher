# Cineplex SeatWatcher — REPORT.md (canonical living doc)

**Owner:** Amir Shetaia · **Created:** 2026-07-29 · **Location:** `~/personal/seatwatcher`
**Goal:** Personal web app — pick movie + theatre + seat rules (row letters + seat-number range),
watch Cineplex, and **alert by Email (Resend) + Telegram** the instant a matching seat opens.
Also **wait for future-week schedules to be published** and auto-start seat-watching when they appear.
**Decisions:** Alert-only (deep buy link, no auto-purchase) · Email + Telegram · Adaptive polling.
Plan file: `~/.claude/plans/cineplex-seatwatcher-plan.md`.

## Stack (mirrors Recipe Box / Council)
Next.js 15 App Router + Supabase + Vercel (cron) + Resend + Telegram bot. Nothing runs locally.

---

## Investigation log

### 2026-07-29 — Step 0 endpoint capture (feasibility) — PARTIAL, feasibility CONFIRMED
- Cineplex = **no official API**; backend is **Vista**. Old `www.cineplex.com/api/v1/*` routes are **dead (404)** — site rebuilt as Next.js.
- **Live gateway = `https://apis.cineplex.com/prod/...`** behind Azure APIM, needs header `Ocp-Apim-Subscription-Key`.
  - Captured live keys (shipped client-side): `477f072109904a55927ba2c3bf9f77e3` (target/personalized-smart-banner),
    `REDACTED` (`prod/utilities/v1/GetLocation`).
  - Probing guessed paths with key2 → `404 {"statusCode":404,"message":"Resource not found"}` = **key accepted, path wrong** (not 401). Good.
- **Stable secondary channel:** `https://www.cineplex.com/_next/data/{buildId}/en/movie/{slug}.json` → 200, ~50KB.
  - `pageProps.movieDetails` has: `id, parentFilmId, titleId, name, slug, formats, movieExperiences, isImax, hasShowtimes, isNowPlaying, isComingSoon, runtimeInMinutes, ratings, ...`
  - buildId observed: `Y5g7gGOqEWRSUuXaA7Zru` (changes on each Cineplex deploy — must be scraped from any page's `<script id="__NEXT_DATA__">` or a document request).
  - **Sessions/showtimes and seat layouts are NOT embedded** here — they're live `apis.cineplex.com` calls made by the "ShowtimesDrawer" + seat-selection screen.
- Capture harness: `scripts/capture.mjs` (Playwright, `executablePath:/usr/bin/google-chrome`). Logs API-like requests + subscription keys.

### Step 0 endpoint capture — ✅ COMPLETE (2026-07-29)
All 6 endpoints captured via `scripts/capture.mjs` + `scripts/seatcap.mjs` (drove Fairview/Spider-Man/Odyssey flow, dismissed OneTrust cookie banner, then direct-curled + loaded a bookable session's `seatMapUrl`). Full table below. No auth beyond the static subscription key.

### User requirements mapped to endpoints
- **Multiple locations** → `theatres` list (multi-select in UI); poll `showtimes` per selected `locationId`.
- **Updated movie list on site** → `movies/bookable` (refresh periodically).
- **Wait for next-week schedule** → poll `dates/bookable?filmId=` per watched film; when the array gains the target date → schedule released → start seat watch + alert.
- Watch movies now: Spider-Man Brand New Day (filmId 37997), The Odyssey (filmId 37617); first theatre: Fairview Mall (7115).

## Endpoints table — ALL CAPTURED ✅ (2026-07-29)
Base: `https://apis.cineplex.com/prod` · Header: `Ocp-Apim-Subscription-Key: REDACTED` (theatrical+ticketing) · `?language=en`
| Purpose | Endpoint | Notes |
|---|---|---|
| Theatres (multi-location select) | `GET /cpx/theatrical/api/v1/theatres?language=en[&filmId=&lat=&lon=&postalCode=]` | `{favouriteTheatres,nearbyTheatres,otherTheatres}`; each `{theatreId,theatreName,shortTheatreName,theatreUrl,location{address,city,geoLocation}}`. **Fairview Mall = theatreId 7115.** |
| Bookable movies (live site list) | `GET /cpx/theatrical/api/v1/movies/bookable?language=en` | full now-bookable movie list w/ ids, posters, formats |
| Bookable dates (**schedule-release signal**) | `GET /cpx/theatrical/api/v1/dates/bookable?filmId={id}` | JSON array of ISO dates. Grows when a new week is published → this is the Phase-A trigger. Spider-Man(37997)=9d, Odyssey(37617)=23d as of 7/29 |
| Filters | `GET /cpx/theatrical/api/v2/filters?language=en` | formats/experiences |
| Showtimes/sessions | `GET /cpx/theatrical/api/v1/showtimes?language=en&locationId={theatreId}&date=M/D/YYYY&filmId={id}` | array `[{theatre,theatreId,dates:[{startDate,movies:[{id,name,experiences:[{experienceTypes,sessions:[…]}]}]}]}]`. Session: `{vistaSessionId(=showtimeId), showStartDateTime, isReservedSeating, seatsRemaining, isSoldOut, isInThePast, auditorium, seatMapUrl, ticketingUrl, deeplinkUrl}` — **seatsRemaining is free here (coarse watch)** |
| Seat layout (static) | `GET /ticketing/api/v1/theatre/{theatreId}/showtime/{showtimeId}/seat-layout` | `{totalRows,totalColumns,standardSeats{rows:[{number,physicalNumber,label:"CC",seats:[{id:"1_14_26",column,columnPhysicalNumber,label:"CC1",type}]}]},dboxSeats,balconySeats}`. seat.label = rowLetters+seatNum |
| Seat availability (live) | `GET /ticketing/api/v1/theatre/{theatreId}/showtime/{showtimeId}/seat-availability` | `{seatAvailabilities:{"1_14_26":"Available"|"Sold"|…}, isSoldOut, isPostShowtime}`. **Join by seat.id → status** for row/seat-number rules |
| Buy deep link | session `deeplinkUrl` / `seatMapUrl` (`www.cineplex.com/en-Mobile/ticketing/preview?theatreId=&showtimeId=`) | put in the alert |

**Normalizer:** join layout `rows[].seats[].{id,label}` with availability `seatAvailabilities[id]`; parse `label` → `{rowLetters, seatNumber}`; keep `status==="Available"`. No login/session token needed — just the static subscription key + scraping it (+ buildId) from a live page as a refresh path.

## Risks
- Undocumented endpoints + subscription key can rotate → isolate in `lib/cineplex/endpoints.ts`; bootstrap that re-scrapes the key + buildId from a live page; opentheatreseats.com snapshot fallback; self-health alert if adapter starts failing (silence ≠ "no seats").

## Secrets needed from user (agent can't read `.env`)
`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY` + from-address, `TELEGRAM_BOT_TOKEN` + `ALLOWED_TELEGRAM_USER_ID`, `EDIT_KEY`, `CRON_SECRET`, `VERCEL_TOKEN`.

## Status (2026-07-29): CODE COMPLETE + verified. Only deploy steps (user auth) remain.
Built & verified: Cineplex adapter, match engine (13 tests green), two-phase poll engine
(tz-correct via showStartDateTimeUtc, cost-budgeted, adaptive cadence, dedupe, purge),
Resend + Telegram notify, health monitor + daily heartbeat, watcher CRUD + status/poll/seatmap
APIs, dashboard + wizard UI (health banner, posters, seat-map preview, check-now, toasts), PWA
manifest/icons, README. `next build` clean (14 routes); live-verified seatmap route (J5–J20 match)
+ wizard against live Cineplex.
Remaining (needs user): Supabase OAuth → create project + apply schema.sql → fill env; Telegram
/start → capture chat id; `vercel --prod` + env + setWebhook; test-alert.
NOTE: /api/cineplex/theatres returns a default (non-geo) nearby set (Montréal-ish) + full 152;
Fairview (7115) is found via the wizard filter box. Could pass lat/lon later for better defaults.
