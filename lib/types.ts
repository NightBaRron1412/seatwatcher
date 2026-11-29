export type SeatStatus = 'Available' | 'Sold' | 'Unknown' | string;

// x/y are physical grid positions (area offset + column/row). Adjacency and centering use x, never seat numbers.
export interface Seat { row: string; num: number; col: number; id: string; status: SeatStatus; type: string; x?: number; y?: number }
export interface SeatRow { row: string; seats: Seat[] }
export type SeatMap = SeatRow[];

export interface Theatre {
  theatreId: number;
  theatreName: string;
  shortTheatreName: string;
  theatreUrl: string;
  city?: string;
  address?: string;
}

// booking = tickets on sale; announced = known release, no showtimes yet (a watch waits for them)
export type MovieAvailability = 'now_showing' | 'presale' | 'announced';
export interface Movie {
  id: number;
  name: string;
  filmUrl?: string;
  mediumPosterImageUrl?: string;
  largePosterImageUrl?: string;
  releaseDate?: string;
  runtimeInMinutes?: number;
  availability?: MovieAvailability;
}

export interface Session {
  showtimeId: number;
  startDateTime: string;    // theatre-local ET, no offset — display only
  startDateTimeUtc: string; // unambiguous instant — use for time math
  experienceTypes: string[];
  seatsRemaining: number;
  isSoldOut: boolean;
  isReservedSeating: boolean;
  isEnabledOnline: boolean;
  isInThePast: boolean;
  auditorium?: string;
  buyUrl: string;
}

export interface SeatRule {
  rowLetters: string[];        // e.g. ["G","H","J"]
  seatMin: number;
  seatMax: number;
  minContiguous: number;       // 1 = any single seat
  excludeSideSeats: number;    // trim N from each end of a row by position
  seatType?: 'any' | 'standard' | 'dbox'; // which seat kind to match (default any); wheelchair/companion never match
  centered?: boolean;          // only the central ~50% of the auditorium width
  // ---- soft preferences: rank valid matches, never widen or override the hard rules above ----
  depth?: number;              // ideal distance from the screen, 0 = front row .. 1 = back row
  preferFromHour?: number;     // preferred showtime window (local hour, inclusive)
  preferToHour?: number;
  offPeakMinTier?: MatchTier;  // outside the preferred window, only alert for this tier or better
  notifyNewShowtimes?: boolean; // also alert when a new screening matching the filters appears
}

export type MatchTier = 'ideal' | 'great' | 'acceptable';
export interface SeatPick { row: string; seats: string[]; tier: MatchTier; reason: string }

export interface MatchResult {
  hasMatch: boolean;
  bestBlock: { row: string; startSeat: number; endSeat: number; length: number } | null;
  matchedSeats: string[];      // human labels e.g. "J5"
  totalAvailable: number;      // available seats within the rule's row/number zone
  pick: SeatPick | null;       // best group of exactly minContiguous seats, ranked by soft preferences
}

export type WatcherStatus = 'waiting_schedule' | 'active' | 'paused' | 'done';

export interface Watcher {
  id: string;
  label: string;
  status: WatcherStatus;
  film_id: number;
  movie_title: string;
  poster_url: string | null;
  theatre_ids: number[];
  theatre_names: string[];
  target_date: string | null;      // legacy single day (still honored)
  target_dates: string[] | null;   // multi-pick specific days 'YYYY-MM-DD'
  date_range_start: string | null;
  date_range_end: string | null;
  weekdays: number[] | null;        // 0=Sun..6=Sat; null/empty = all days
  earliest_hour: number | null;     // local ET hour 0-23; null = any
  latest_hour: number | null;
  format_filter: string | null;    // legacy single-substring match (still honored)
  formats_all: string[] | null;    // session must include ALL these experience tags
  formats_none: string[] | null;   // session must include NONE of these (e.g. "3D")
  notify_on_reopen: boolean;        // only alert when a showtime goes sold-out -> available
  rules: SeatRule;
  channels: { email: boolean; telegram: boolean };
  next_poll_at: string;
  poll_interval_sec: number;
  snooze_until: string | null;
  created_at: string;
}
