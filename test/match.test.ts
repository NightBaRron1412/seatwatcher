import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchSeats } from '../lib/match';
import type { SeatMap } from '../lib/types';

// helper: build a row from a compact string, '.'=available 'X'=sold, seat nums start at 1
function row(letter: string, pattern: string): SeatMap[number] {
  return {
    row: letter,
    seats: pattern.split('').map((c, i) => ({
      row: letter, num: i + 1, col: i + 1, id: `${letter}_${i + 1}`,
      status: c === '.' ? 'Available' : 'Sold', type: 'Standard',
    })),
  };
}

test('finds a contiguous block in an allowed row', () => {
  const map = [row('G', '..XX....X')]; // avail: 1,2 then 5,6,7,8
  const r = matchSeats(map, { rowLetters: ['G'], seatMin: 1, seatMax: 99, minContiguous: 3, excludeSideSeats: 0 });
  assert.equal(r.hasMatch, true);
  assert.deepEqual(r.bestBlock, { row: 'G', startSeat: 5, endSeat: 8, length: 4 });
});

test('ignores rows not in rowLetters', () => {
  const map = [row('A', '........')];
  const r = matchSeats(map, { rowLetters: ['G', 'H'], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0 });
  assert.equal(r.hasMatch, false);
  assert.equal(r.totalAvailable, 0);
});

test('respects seat number range', () => {
  const map = [row('G', '........')]; // all available 1..8
  const r = matchSeats(map, { rowLetters: ['G'], seatMin: 4, seatMax: 6, minContiguous: 2, excludeSideSeats: 0 });
  assert.equal(r.totalAvailable, 3); // seats 4,5,6
  assert.deepEqual(r.bestBlock, { row: 'G', startSeat: 4, endSeat: 6, length: 3 });
});

test('excludeSideSeats trims by position, not seat number', () => {
  const map = [row('G', '........')]; // 8 seats
  const r = matchSeats(map, { rowLetters: ['G'], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 2 });
  // seats 3..6 remain
  assert.equal(r.totalAvailable, 4);
  assert.equal(r.bestBlock?.startSeat, 3);
  assert.equal(r.bestBlock?.endSeat, 6);
});

test('minContiguous not met -> no match even if seats exist', () => {
  const map = [row('G', '.X.X.X.X')]; // singletons only
  const r = matchSeats(map, { rowLetters: ['G'], seatMin: 1, seatMax: 99, minContiguous: 2, excludeSideSeats: 0 });
  assert.equal(r.hasMatch, false);
  assert.equal(r.totalAvailable, 4); // counted, but no run of 2
});

test('wheelchair + companion seats are never matched', () => {
  const map: SeatMap = [{
    row: 'A', seats: [
      { row: 'A', num: 1, col: 1, id: 'a1', status: 'Available', type: 'Wheelchair' },
      { row: 'A', num: 2, col: 2, id: 'a2', status: 'Available', type: 'Companion' },
      { row: 'A', num: 3, col: 3, id: 'a3', status: 'Available', type: 'Standard' },
      { row: 'A', num: 4, col: 4, id: 'a4', status: 'Available', type: 'Standard' },
    ],
  }];
  const r = matchSeats(map, { rowLetters: ['A'], seatMin: 1, seatMax: 9, minContiguous: 2, excludeSideSeats: 0 });
  assert.equal(r.totalAvailable, 2);            // only the 2 standard seats
  assert.deepEqual(r.bestBlock, { row: 'A', startSeat: 3, endSeat: 4, length: 2 });
});

test('seatType dbox matches only D-BOX seats (center of the row)', () => {
  const seats = 'SSSDDDSSS'.split('').map((c, i) => ({
    row: 'H', num: i + 1, col: i + 1, id: 'h' + i, status: 'Available' as const,
    type: c === 'D' ? 'D-BOX' : 'Standard',
  }));
  const map: SeatMap = [{ row: 'H', seats }];
  const r = matchSeats(map, { rowLetters: ['H'], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0, seatType: 'dbox' });
  assert.equal(r.totalAvailable, 3);            // the 3 D-BOX seats
  assert.deepEqual(r.bestBlock, { row: 'H', startSeat: 4, endSeat: 6, length: 3 });
});

test('centered keeps only the middle band of a row', () => {
  const seats = '............'.split('').map((_, i) => ({
    row: 'E', num: i + 1, col: i + 1, id: 'e' + i, status: 'Available' as const, type: 'Standard',
  })); // 12 seats
  const map: SeatMap = [{ row: 'E', seats }];
  const r = matchSeats(map, { rowLetters: ['E'], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0, centered: true });
  // central 25%..75% of 12 -> indices 3..9 -> seats 4..9
  assert.equal(r.bestBlock?.startSeat, 4);
  assert.equal(r.bestBlock?.endSeat, 9);
});

test('sold-out row -> no match', () => {
  const map = [row('G', 'XXXXXXXX')];
  const r = matchSeats(map, { rowLetters: ['G'], seatMin: 1, seatMax: 99, minContiguous: 1, excludeSideSeats: 0 });
  assert.equal(r.hasMatch, false);
});
