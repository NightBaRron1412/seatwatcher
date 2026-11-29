// Pure seat-rule engine. Knows nothing about Cineplex — takes a normalized SeatMap.
// Hard rules (rows, seat numbers, seat type, centre band, group size, physical adjacency) decide
// whether seats are valid at all. Soft preferences (depth, centring) only RANK valid groups.
import type { MatchResult, MatchTier, Seat, SeatMap, SeatPick, SeatRule } from './types';

const TIER_RANK: Record<MatchTier, number> = { ideal: 3, great: 2, acceptable: 1 };
export const tierRank = (t: MatchTier | null | undefined) => (t ? TIER_RANK[t] : 0);

const xOf = (s: Seat) => s.x ?? s.col;

export function matchSeats(map: SeatMap, rule: SeatRule): MatchResult {
  const want = rule.rowLetters?.length ? new Set(rule.rowLetters.map((x) => x.toUpperCase())) : null; // none = any row
  const min = rule.seatMin ?? 1;
  const max = rule.seatMax ?? 999;
  const need = Math.max(1, rule.minContiguous ?? 1);
  const trim = Math.max(0, rule.excludeSideSeats ?? 0);
  const seatType = rule.seatType ?? 'any';

  // auditorium geometry (whole room, so "centre" means the room's centre, not each row's)
  let xMin = Infinity, xMax = -Infinity;
  for (const r of map) for (const s of r.seats) { const x = xOf(s); if (x < xMin) xMin = x; if (x > xMax) xMax = x; }
  const width = Math.max(1, xMax - xMin);
  const xc = (xMin + xMax) / 2;
  const ys = map.map((r, i) => r.seats[0]?.y ?? i);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const depthOf = (i: number) => (yMax === yMin ? 0.5 : (ys[i] - yMin) / (yMax - yMin));

  let best: MatchResult['bestBlock'] = null;
  let pick: (SeatPick & { cost: number }) | null = null;
  const matched: string[] = [];
  let total = 0;

  map.forEach((r, ri) => {
    if (want && !want.has(r.row)) return;
    const n = r.seats.length;
    const zone = r.seats.slice(trim, Math.max(trim, n - trim)); // side trim is by position within the row
    const ok = (s: Seat) => {
      if (s.type === 'Wheelchair' || s.type === 'Companion') return false; // never accessible seats
      if (seatType === 'dbox' && s.type !== 'D-BOX') return false;
      if (seatType === 'standard' && s.type !== 'Standard') return false;
      if (rule.centered && Math.abs(xOf(s) - xc) > width / 4) return false;
      return s.status === 'Available' && s.num >= min && s.num <= max;
    };
    let run: Seat[] = [];
    const flush = () => {
      if (run.length >= need) {
        for (const s of run) matched.push(s.row + s.num);
        if (!best || run.length > best.length)
          best = { row: r.row, startSeat: run[0].num, endSeat: run[run.length - 1].num, length: run.length };
        for (let i = 0; i + need <= run.length; i++) {
          const win = run.slice(i, i + need);
          const cand = rank(win, depthOf(ri), rule.depth, (xOf(win[0]) + xOf(win[need - 1])) / 2, xc, width);
          if (!pick || cand.cost < pick.cost) pick = { ...cand, row: r.row, seats: win.map((s) => s.row + s.num) };
        }
      }
      run = [];
    };
    for (const s of zone) {
      if (!ok(s)) { flush(); continue; }
      total++;
      // physical adjacency: an aisle or missing seat (x gap) breaks the group even if numbers are consecutive
      if (run.length && xOf(s) - xOf(run[run.length - 1]) !== 1) flush();
      run.push(s);
    }
    flush();
  });

  const p = pick as (SeatPick & { cost: number }) | null;
  return {
    hasMatch: !!best, bestBlock: best, matchedSeats: matched, totalAvailable: total,
    pick: p ? { row: p.row, seats: p.seats, tier: p.tier, reason: p.reason } : null,
  };
}

function rank(win: Seat[], depth: number, target: number | undefined, cx: number, xc: number, width: number) {
  const centerErr = Math.abs(cx - xc) / (width / 2);
  const depthErr = target == null ? 0 : Math.abs(depth - target);
  const tier: MatchTier =
    centerErr <= 0.25 && depthErr <= 0.12 ? 'ideal' :
    centerErr <= 0.5 && depthErr <= 0.25 ? 'great' : 'acceptable';
  const n = win.length;
  const where = centerErr <= 0.25 ? 'centred' : centerErr <= 0.5 ? 'near the centre' : 'toward the side';
  let dist: string;
  if (target == null) dist = depth < 0.34 ? 'in the front third' : depth < 0.67 ? 'mid-auditorium' : 'in the back third';
  else if (depthErr <= 0.12) dist = 'at your ideal distance';
  else dist = depth < target ? 'a little closer to the screen than ideal' : 'a little farther back than ideal';
  const reason = `${n === 1 ? '1 seat' : `${n} seats together`} in row ${win[0].row}, ${where}, ${dist}`;
  return { tier, reason, cost: centerErr + 2 * depthErr };
}

// Stable signature for dedupe: "<tier>|<best pick>|<all matching seats>". '' = no match.
// Older rows are "<seats>" or "<tier>|<seats>"; the readers below accept all three.
export function matchSignature(m: MatchResult): string {
  if (!m.hasMatch) return '';
  return `${m.pick?.tier ?? 'acceptable'}|${(m.pick?.seats ?? []).join(',')}|${m.matchedSeats.slice().sort().join(',')}`;
}
export function sigTier(sig: string): MatchTier | null {
  if (!sig) return null;
  const t = sig.split('|')[0];
  return t === 'ideal' || t === 'great' ? t : 'acceptable';
}
const list = (x: string | undefined) => (x || '').split(',').filter(Boolean);
export function sigSeats(sig: string): string[] {
  if (!sig) return [];
  const p = sig.split('|');
  return list(p.length === 1 ? p[0] : p[p.length - 1]);
}
export function sigPick(sig: string): string[] {
  const p = sig.split('|');
  return p.length === 3 ? list(p[1]) : sigSeats(sig).slice(0, 1);
}
