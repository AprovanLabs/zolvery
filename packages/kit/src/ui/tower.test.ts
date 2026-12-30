import { describe, expect, it } from 'vitest';
import { chainSteps, shownLayers } from './tower';

describe('shownLayers', () => {
  it('keeps both ends and every change of color', () => {
    const l = [1, 1, 1, 1, 0, 0, 0, 0, 0, 0].map((seat) => ({ seat }));
    expect(shownLayers(l, 12)).toHaveLength(10);
    const s = shownLayers(l, 5);
    expect(s).toHaveLength(5);
    expect(s[0]).toBe(l[0]);
    expect(s).toContain(l[3]);
    expect(s[4]).toBe(l[9]);
  });
});

describe('chainSteps', () => {
  const a = { path: [0, 2, 4] };
  const b = { path: [0, 2, 6] };
  const c = { path: [9, 8] };
  const d = { path: [20, 22, 24, 20] };
  const all = [a, b, c, d];
  const ends = (chosen: number[]) => chainSteps(all, chosen).map((s) => [s.from, s.to, !!s.done]);

  it('offers next stops and ends only one path reaches', () => {
    expect(ends([])).toEqual([
      [0, 2, false],
      [9, 8, true],
      [20, 22, false],
      [0, 4, true],
      [0, 6, true],
    ]);
  });

  it('follows the path chosen so far', () => {
    expect(ends([0, 2])).toEqual([
      [0, 4, true],
      [0, 6, true],
    ]);
    expect(ends([20, 22])).toEqual([[20, 24, false]]);
    expect(chainSteps(all, [20, 22, 24])[0].done).toBe(d);
    expect(ends([0, 7])).toEqual([]);
  });

  it('holds back an end two paths share', () => {
    const two = [{ path: [0, 1, 5] }, { path: [0, 2, 5] }];
    expect(chainSteps(two, []).map((s) => s.to)).toEqual([1, 2]);
  });
});
