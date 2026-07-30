// Pure seat-rule engine. Knows nothing about Cineplex — takes a normalized SeatMap.
import type { MatchResult, SeatMap, SeatRule } from './types';

export function matchSeats(map: SeatMap, rule: SeatRule): MatchResult {
  const want = new Set(rule.rowLetters.map((x) => x.toUpperCase()));
  const min = rule.seatMin ?? 1;
  const max = rule.seatMax ?? 999;
  const need = Math.max(1, rule.minContiguous ?? 1);
  const trim = Math.max(0, rule.excludeSideSeats ?? 0);

  let best: MatchResult['bestBlock'] = null;
  const matched: string[] = [];
  let total = 0;

  for (const r of map) {
    if (!want.has(r.row)) continue;
    const zone = trim > 0 ? r.seats.slice(trim, r.seats.length - trim) : r.seats;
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
      // never match accessible seats (wheelchair spaces + their companion seats)
      if (s.type === 'Wheelchair' || s.type === 'Companion') { flush(); continue; }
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
