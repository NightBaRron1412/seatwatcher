export type SeatStatus = 'Available' | 'Sold' | 'Unknown' | string;

export interface Seat { row: string; num: number; col: number; id: string; status: SeatStatus }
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

export interface Movie {
  id: number;
  name: string;
  filmUrl?: string;
  mediumPosterImageUrl?: string;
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
}

export interface MatchResult {
  hasMatch: boolean;
  bestBlock: { row: string; startSeat: number; endSeat: number; length: number } | null;
  matchedSeats: string[];      // human labels e.g. "J5"
  totalAvailable: number;      // available seats within the rule's row/number zone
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
  target_date: string | null;      // 'YYYY-MM-DD' single day, or null = any bookable day
  date_range_start: string | null;
  date_range_end: string | null;
  format_filter: string | null;    // substring match on experienceTypes, nullable
  rules: SeatRule;
  channels: { email: boolean; telegram: boolean };
  next_poll_at: string;
  poll_interval_sec: number;
  created_at: string;
}
