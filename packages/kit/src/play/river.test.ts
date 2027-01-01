import { describe, expect, it } from 'vitest';
import { chance } from '../runtime/chance';
import { distanceToPath } from './generate';
import { grid } from './grid';
import {
  downhill,
  findStreams,
  makeRiver,
  makeStream,
  type River,
  riverNet,
  streamBanks,
  streamRiver,
  streamSides,
  streamStraights,
} from './river';
import { onlySolution } from './sheet';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));

function crosses({ at, channels }: River) {
  const side = (a: number[], b: number[], c: number[]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const [a, b] of channels)
    for (const [c, d] of channels) {
      if (a === c || b === d || a === d || b === c) continue;
      if (side(at[a], at[b], at[c]) * side(at[a], at[b], at[d]) < 0)
        if (side(at[c], at[d], at[a]) * side(at[c], at[d], at[b]) < 0) return true;
    }
  return false;
}

describe('rivers', () => {
  it('makes the same river from the same seed', () => {
    expect(makeRiver(seed(3))).toEqual(makeRiver(seed(3)));
    expect(makeRiver(seed(3))).not.toEqual(makeRiver(seed(4)));
  });

  it('joins every spring to the mouths without crossing', () => {
    for (let i = 0; i < 40; i++) {
      const springs = 1 + (i % 3);
      const mouths = 1 + ((i >> 1) % 4);
      const r = makeRiver(seed(i), {
        length: 3 + (i % 6),
        width: 2 + (i % 4),
        springs,
        mouths,
        wobble: 1,
        branching: (i % 5) / 4,
      });
      const net = riverNet(r);
      expect(net.springs).toHaveLength(springs);
      expect(net.mouths).toHaveLength(mouths);
      expect(net.groups(() => true)).toHaveLength(1);
      expect(crosses(r)).toBe(false);
      for (const f of net.forks) expect(net.below(f)).toHaveLength(2);
    }
  });

  it('aims for a number of forks', () => {
    for (let i = 0; i < 10; i++) {
      const net = riverNet(makeRiver(seed(i), { length: 7, width: 3, forks: 6 }));
      expect(Math.abs(net.forks.length - 6)).toBeLessThanOrEqual(1);
    }
  });

  it('puts the same number of forks on every way down an even river', () => {
    for (let i = 0; i < 20; i++) {
      const r = makeRiver(seed(i), { length: 6, width: 4, mouths: 2, even: true });
      const net = riverNet(r);
      expect(crosses(r)).toBe(false);
      for (const way of net.courses(0, undefined, 500))
        expect(way.filter((e) => net.below(r.channels[e][0]).length > 1)).toHaveLength(6);
      const odds = net.odds();
      expect(odds.points[net.mouths[0]]).toBeGreaterThan(0);
      expect(odds.points[net.mouths[0]] + odds.points[net.mouths[1]]).toBeCloseTo(1);
    }
  });

  it('orders forks from left to right whichever way it flows', () => {
    const right = { down: [-1, 0], up: [1, 0], right: [0, 1], left: [0, -1] } as const;
    for (const toward of ['down', 'up', 'left', 'right'] as const) {
      const r = makeRiver(seed(2), { toward, even: true, bounds: [0, 0, 10, 20] });
      const net = riverNet(r);
      const [a, b] = net.below(0).map((e) => r.at[r.channels[e][1]]);
      expect((b[0] - a[0]) * right[toward][0] + (b[1] - a[1]) * right[toward][1]).toBeGreaterThan(
        0,
      );
      for (const [x, y] of r.at) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(20);
      }
    }
  });

  it('follows and measures the water', () => {
    // A diamond with a tail.
    const r: River = {
      at: [
        [1, 0],
        [0, 1],
        [2, 1],
        [1, 2],
        [1, 3],
      ],
      channels: [
        [0, 1],
        [0, 2],
        [1, 3],
        [2, 3],
        [3, 4],
      ],
    };
    const net = riverNet(r);
    expect(net.forks).toEqual([0]);
    expect(net.joins).toEqual([3]);
    // Facing down, the left bank is on the right of the screen.
    expect(net.below(0)).toEqual([1, 0]);
    expect(net.flow([1])).toEqual([0, 2, 4]);
    expect(net.flow(() => 1)).toEqual([1, 3, 4]);
    expect(net.flow(undefined, 3)).toEqual([4]);
    expect(net.odds().channels).toEqual([0.5, 0.5, 0.5, 0.5, 1]);
    expect(net.odds(0, (e) => (e === 0 ? 3 : 1)).points[1]).toBe(0.75);
    expect(net.downstream(0)).toHaveLength(4);
    expect(net.upstream(3)).toHaveLength(3);
    expect(net.courses()).toHaveLength(2);
    expect(net.courses(0, 2)).toEqual([[1]]);
    expect(net.path(0, 4, (e) => (e === 1 ? 5 : 1))).toEqual({ cost: 3, edges: [0, 2, 4] });
    expect(net.path(4, 0)).toBeNull();
    const spots = net.spots({ aside: 0.4, taken: [r.at[0]] });
    expect(spots.length).toBeGreaterThan(2);
    for (const s of spots)
      for (const [a, b] of r.channels)
        expect(distanceToPath(s.at, [r.at[a], r.at[b]], false)).toBeGreaterThan(0.39);
    expect(() => riverNet({ at: r.at, channels: [[1, 0]] })).toThrow();
  });
});

describe('streams', () => {
  const g = grid(8, 7);

  it('winds downhill from top to bottom', () => {
    for (let i = 0; i < 30; i++) {
      const s = makeStream(seed(i), g, { length: [12, 18], wander: 0.7 })!;
      expect(s).not.toBeNull();
      expect(g.row(s[0])).toBe(0);
      expect(g.row(s[s.length - 1])).toBe(7);
      expect(s.length).toBeGreaterThanOrEqual(12);
      expect(s.length).toBeLessThanOrEqual(18);
      for (let k = 1; k < s.length; k++) expect(downhill(g, s[k - 1])).toContain(s[k]);
      for (let k = 0; k < s.length; k++)
        expect(g.neighbors(s[k]).filter((j) => s.includes(j)).length).toBeLessThanOrEqual(2);
      expect(riverNet(streamRiver(g, s)).flow()).toHaveLength(s.length - 1);
    }
  });

  it('passes given cells over given heights', () => {
    const height = g.fill((_, _r, c) => c);
    const s = makeStream(seed(1), g, {
      from: g.at(0, 6),
      to: g.at(7, 0),
      through: [g.at(5, 4)],
      height,
      open: (i) => i !== g.at(2, 5),
    })!;
    expect(s).toContain(g.at(5, 4));
    expect(s).not.toContain(g.at(2, 5));
    for (let k = 1; k < s.length; k++) expect(height[s[k]]).toBeLessThanOrEqual(height[s[k - 1]]);
    expect(makeStream(seed(1), g, { open: (i) => g.row(i) !== 3 })).toBeNull();
  });

  it('finds the one stream that fits', () => {
    const h = grid(4, 4);
    const all = findStreams(h, { from: 0, to: 15 }, 100);
    expect(all.found).toBeGreaterThan(5);
    const want = [0, 1, 5, 9, 10, 11, 15];
    const one = findStreams(h, {
      from: 0,
      to: 15,
      allow: (i) => want.includes(i),
      fits: (s) => s.length === want.length,
    });
    expect(onlySolution(one)).toEqual(want);
  });

  it('tells banks, sides, and straights apart', () => {
    const h = grid(4, 4);
    const s = [1, 5, 6, 10, 14];
    const banks = streamBanks(h, s);
    // Flowing down, the right bank lies to the left of the screen.
    expect(banks[h.at(0, 0)]).toBe(1);
    expect(banks[h.at(3, 1)]).toBe(1);
    expect(banks[h.at(0, 3)]).toBe(-1);
    expect(banks[h.at(3, 3)]).toBe(-1);
    expect(banks[5]).toBe(0);
    expect(streamStraights(h, s)).toEqual([{ cell: 10, dir: [1, 0] }]);
    expect(streamSides(h, s)).toContainEqual({ cell: 11, water: 10, dir: [0, -1], side: -1 });
  });
});
