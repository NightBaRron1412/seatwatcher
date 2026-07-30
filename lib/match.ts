// Pure seat-rule engine. Knows nothing about Cineplex — takes a normalized SeatMap.
import type { MatchResult, SeatMap, SeatRule } from './types';

export function matchSeats(map: SeatMap, rule: SeatRule): MatchResult {
  const want = new Set(rule.rowLetters.map((x) => x.toUpperCase()));
  const min = rule.seatMin ?? 1;
  const max = rule.seatMax ?? 999;
  const need = Math.max(1, rule.minContiguous ?? 1);
  const trim = Math.max(0, rule.excludeSideSeats ?? 0);
  const seatType = rule.seatType ?? 'any';
  const centered = !!rule.centered;

  let best: MatchResult['bestBlock'] = null;
  const matched: string[] = [];
  let total = 0;

  for (const r of map) {
    if (!want.has(r.row)) continue;
    const n = r.seats.length;
    // central band (by position within the row) when "centered" is on
    let lo = 0, hi = n;
    if (centered) { lo = Math.floor(n * 0.25); hi = Math.ceil(n * 0.75); }
    lo = Math.max(lo, trim); hi = Math.min(hi, n - trim);
    const zone = r.seats.slice(lo, Math.max(lo, hi));
    let run: typeof zone = [];
    const flush = () => {
      if (run.length >= need) {
        for (const s of run) matched.push(s.row + s.num);
        if (!best || run.length > best.length)
          best = { row: r.row, startSeat: run[0].num, endSeat: run[run.length - 1].num, length: run.length };
      }
      run = [];
    };
    for (const s of zone) {
      if (s.type === 'Wheelchair' || s.type === 'Companion') { flush(); continue; } // never accessible seats
      if (seatType === 'dbox' && s.type !== 'D-BOX') { flush(); continue; }
      if (seatType === 'standard' && s.type !== 'Standard') { flush(); continue; }
      const ok = s.status === 'Available' && s.num >= min && s.num <= max;
      if (ok) { total++; run.push(s); } else flush();
    }
    flush();
  }
  return { hasMatch: !!best, bestBlock: best, matchedSeats: matched, totalAvailable: total };
}

// Stable signature of a match, for dedupe (alert only when this changes false->true or set grows)
export function matchSignature(m: MatchResult): string {
  return m.hasMatch ? m.matchedSeats.slice().sort().join(',') : '';
}
