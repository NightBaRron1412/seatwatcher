-- SeatWatcher schema. Single-user app: writes via service role, no public access.
create table if not exists watchers (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  status text not null default 'active',              -- waiting_schedule|active|paused|done
  film_id int not null,
  movie_title text not null,
  poster_url text,
  theatre_ids int[] not null,
  theatre_names text[] not null default '{}',
  target_date date,                                   -- single day; null = any bookable day
  date_range_start date,
  date_range_end date,
  format_filter text,                                 -- substring match on experienceTypes
  rules jsonb not null,                               -- SeatRule
  channels jsonb not null default '{"email":true,"telegram":true}',
  next_poll_at timestamptz not null default now(),
  poll_interval_sec int not null default 900,
  created_at timestamptz not null default now()
);
create index if not exists watchers_due on watchers (next_poll_at) where status in ('active','waiting_schedule');

-- one row per (watcher, showtime) we are tracking; holds last match signature for dedupe
create table if not exists showtimes_seen (
  id uuid primary key default gen_random_uuid(),
  watcher_id uuid not null references watchers(id) on delete cascade,
  showtime_id int not null,
  theatre_id int not null,
  starts_at timestamptz,
  format text,
  last_signature text not null default '',            -- matched-seat signature; '' = no match
  seats_remaining int,
  notified_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (watcher_id, showtime_id)
);

-- observability
create table if not exists poll_log (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  watcher_id uuid,
  outcome text,
  note text
);
create index if not exists poll_log_ts on poll_log (ts desc);

-- global runtime settings such as quiet hours and the last working Cineplex key
create table if not exists app_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- DB-backed catalog cache that survives serverless cold starts
create table if not exists cpx_cache (
  k text primary key,
  body jsonb not null,
  fetched_at timestamptz not null default now()
);
create index if not exists cpx_cache_fetched_at on cpx_cache (fetched_at);

alter table watchers enable row level security;         -- no policies => service role only
alter table showtimes_seen enable row level security;
alter table poll_log enable row level security;
alter table app_config enable row level security;
alter table cpx_cache enable row level security;
