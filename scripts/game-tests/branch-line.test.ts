import { expect, it } from 'vitest';
import { grid } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { costOf, EMPTY, gap, HILL, netOf, reach, setup } from '../../games/branch-line/rules';

it('raises ridges with a gap the line can use', () => {
  const random = chance('ab'.repeat(32));
  for (const seats of [3, 4, 5, 6]) {
    let used = 0;
    for (let k = 0; k < 30; k++) {
      const s = setup(seats, {}, random);
      const g = grid(s.size);
      const n = netOf(s);
      const route: number[] = [];
      costOf(n, s.stations, undefined, route);
      const hill = (c: number) => n.ground[c] === HILL;
      const passes = g.cells.filter(
        (c) =>
          n.ground[c] === EMPTY &&
          ((hill(g.step(c, [0, -1])) && hill(g.step(c, [0, 1]))) ||
            (hill(g.step(c, [-1, 0])) && hill(g.step(c, [1, 0])))),
      );
      expect(s.hills.length).toBeGreaterThanOrEqual(4);
      expect(passes.length).toBeGreaterThan(0);
      if (passes.some((c) => route.includes(c))) used++;
      for (const c of s.stations) expect(gap(n, reach(n), c)).toBeLessThan(20);
    }
    expect(used).toBeGreaterThan(20);
  }
});
