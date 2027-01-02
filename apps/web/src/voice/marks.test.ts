import { expect, it } from 'vitest';
import {
  arrange,
  arrangeAll,
  arrowPath,
  isDark,
  numberAt,
  outline,
  spotsOf,
  tellsAll,
  union,
} from './marks';

const at = (x: number, y: number, w = 44, h = w, r = 0) => ({ x, y, w, h, r, turn: 0, light: 1 });

it('draws one choice', () => {
  expect(arrange([null], false)).toEqual({ marks: [] });
  expect(arrange([{ at: [[3]] }], false).marks).toEqual([
    { spots: [3], lag: 0, lands: true, of: 0 },
  ]);
  const d = arrange([{ at: [[1], [2]], travels: true }], false);
  expect(d.arrow).toEqual({ from: [1], to: [2] });
  expect(d.marks[0].lands).toBeUndefined();
  expect(d.marks[1]).toMatchObject({ to: true, lag: 300, lands: true });
});

it('numbers options and keeps their numbers when one is missing', () => {
  const d = arrange([{ at: [[1]] }, null, { at: [[2]] }], true);
  expect(d.marks.map((m) => m.n)).toEqual([1, 3]);
  expect(spotsOf(d)).toEqual([1, 2]);
});

it('tells options apart by where they end, or leaves them unnumbered', () => {
  const apart = arrange([{ at: [[1], [2]] }, { at: [[1], [3]] }], true);
  expect(apart.marks.map((m) => [m.spots[0], m.n])).toEqual([
    [2, 1],
    [3, 2],
  ]);
  const same = arrange([{ at: [[5]] }, { at: [[5]] }], true);
  expect(same.marks).toHaveLength(1);
  expect(same.marks[0].n).toBeUndefined();
});

it('sizes outlines, numbers, and arrows', () => {
  expect(outline(at(10, 10))).toMatchObject({ x: 8.5, w: 47, s: 1, round: false });
  expect(outline(at(0, 0, 200, 100)).r).toBe(15.5);
  expect(outline(at(0, 0, 10)).s).toBe(0.7);
  expect(outline(at(0, 0, 40, 40, 20)).round).toBe(true);
  expect(numberAt(at(0, 0))).toEqual({ x: 15, y: 15 });
  expect(arrowPath(at(0, 0), at(200, 0))?.line).toMatch(/^M/);
  expect(arrowPath(at(0, 0), at(30, 0))).toBeNull();
  expect(isDark(0.4)).toBe(true);
  expect(union([at(0, 0), at(100, 50)])).toMatchObject({ x: 0, y: 0, w: 144, h: 94 });
  expect(union([at(0, 0), null])).toBeNull();
});

it('outlines everything to pick only when each has its own place', () => {
  const d = arrangeAll([{ at: [[1]] }, { at: [[2]] }]);
  expect(d.marks.map((m) => [m.spots[0], m.n])).toEqual([
    [1, undefined],
    [2, undefined],
  ]);
  expect(tellsAll(d, 2, false)).toBe(true);
  expect(arrangeAll([{ at: [[1]] }, null]).marks).toEqual([]);
  expect(arrangeAll([{ at: [[1]] }, { at: [[1]] }]).marks).toEqual([]);
  expect(tellsAll(arrange([{ at: [[5]] }, { at: [[5]] }], true), 2, true)).toBe(false);
});

it('stands in for words only when each mark shows its whole move', () => {
  const one = { at: [[1]] };
  expect(tellsAll(arrange([one, { at: [[2]] }], true), 2, true)).toBe(true);
  expect(tellsAll(arrange([one, { at: [[2, 3]] }], true), 2, true)).toBe(true);
  const moves = arrange([{ at: [[1], [2]], travels: true }, { at: [[3], [4]] }], true);
  expect(moves.marks).toHaveLength(2);
  expect(tellsAll(moves, 2, true)).toBe(false);
  const ends = arrange([{ at: [[1], [2]] }, { at: [[1], [3]] }], true);
  expect(tellsAll(ends, 2, true)).toBe(false);
  expect(tellsAll(arrange([one, { at: [[2]], partial: true }], true), 2, true)).toBe(false);
});
