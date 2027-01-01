import { describe, expect, it } from 'vitest';
import type { Random } from '../api';
import { chance } from '../runtime/chance';
import { flood } from './flood';
import {
  alongPath,
  corridor,
  distanceToPath,
  generate,
  loopGap,
  mirrorHalf,
  pathLength,
  randomLoop,
  randomPoint,
  reachFrom,
  roundCorners,
  scatter,
  splitEdge,
} from './generate';
import { grid } from './grid';
import { hexGrid } from './hex';
import { raceTrack } from './pad';
import type { Point } from './physics';

const seed = (i = 1) => chance(i.toString(16).padStart(64, '0'));
const box = (l: number, t: number, r: number, b: number): Point[] => [
  [l, t],
  [r, t],
  [r, b],
  [l, b],
];

describe('generate', () => {
  it('returns the first playable candidate', () => {
    const made = generate(seed(), {
      make: (_, i) => (i === 0 ? null : i),
      playable: (i) => i >= 3,
      fallback: -1,
    });
    expect(made).toBe(3);
  });

  it('picks the best score and stops early when told', () => {
    const scores = [1, 5, 3, 9];
    const o = { make: (_: Random, i: number) => i, score: (i: number) => scores[i], tries: 4 };
    expect(generate(seed(), { ...o, fallback: -1 })).toBe(3);
    expect(generate(seed(), { ...o, enough: 4, fallback: -1 })).toBe(1);
  });

  it('falls back after the last try', () => {
    let tries = 0;
    const make = () => ++tries;
    expect(generate(seed(), { make, playable: () => false, tries: 5, fallback: 0 })).toBe(0);
    expect(tries).toBe(5);
    expect(generate(seed(), { make: () => null, fallback: () => 'spare' })).toBe('spare');
  });
});

describe('scatter', () => {
  const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  it('spaces points out the same way for one seed', () => {
    const o = {
      from: (r: Random) => randomPoint(r, [0, 0, 200, 200]),
      gap: 40,
      taken: [[100, 100]] as Point[],
      fits: (p: Point) => p[1] > 20,
    };
    const got = scatter(seed(), 6, o);
    expect(got).toHaveLength(6);
    expect(scatter(seed(), 6, o)).toEqual(got);
    expect(scatter(seed(2), 6, o)).not.toEqual(got);
    const all = [...o.taken, ...got];
    for (const [i, a] of all.entries())
      for (const b of all.slice(i + 1)) expect(apart(a, b)).toBeGreaterThanOrEqual(40);
    expect(got.every(o.fits)).toBe(true);
  });

  it('returns fewer when no more fit', () => {
    const g = grid(3);
    expect(scatter(seed(), 9, { from: g.cells, gap: 2, apart: g.distance }).length).toBeLessThan(5);
    expect(() => scatter(seed(), 2, { from: g.cells, gap: 1 })).toThrow(/apart/);
  });
});

describe('paths', () => {
  it('splits edges and mirrors halves', () => {
    expect(splitEdge([0, 0], [10, 20], 2)).toEqual([
      [0, 0],
      [5, 10],
      [10, 20],
    ]);
    expect(
      mirrorHalf(
        [
          [50, 0],
          [20, 30],
          [50, 60],
        ],
        50,
      ),
    ).toEqual([
      [50, 0],
      [20, 30],
      [50, 60],
      [80, 30],
    ]);
  });

  it('rounds corners inside the shape', () => {
    const round = roundCorners(box(0, 0, 100, 100), 20, { steps: 4 });
    expect(round).toHaveLength(20);
    expect(round[0]).toEqual([0, 20]);
    expect(distanceToPath([0, 0], round)).toBeGreaterThan(5);
    const open = roundCorners(
      [
        [0, 100],
        [0, 0],
        [100, 0],
      ],
      500,
      { closed: false, steps: 2 },
    );
    expect(open).toEqual([
      [0, 100],
      [25, 25],
      [100, 0],
    ]);
    expect(roundCorners(box(0, 0, 9, 9), [0, 0, 0, 0])).toEqual(box(0, 0, 9, 9));
  });

  it('follows a path and widens it into a corridor', () => {
    const bend: Point[] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    expect(pathLength(bend)).toBe(200);
    expect(pathLength(box(0, 0, 10, 10), true)).toBe(40);
    expect(alongPath(bend, 0.25)).toEqual([50, 0]);
    expect(alongPath(bend, 0.75, 10)).toEqual([90, 50]);
    expect(alongPath(bend, 2)).toEqual([100, 100]);
    expect(loopGap(corridor(bend, 20), 0)).toBeGreaterThan(0);
    const tight: Point[] = [
      [0, 0],
      [100, 0],
      [100, 40],
      [0, 40],
    ];
    expect(loopGap(corridor(tight, 60), 0)).toBe(0);
    expect(corridor(bend, [20, 20, 40])).toEqual([
      [0, -10],
      [110, -10],
      [120, 100],
      [80, 100],
      [90, 10],
      [0, 10],
    ]);
  });

  it('measures distance to a path and gaps in a loop', () => {
    const sq = box(0, 0, 100, 100);
    expect(distanceToPath([-5, 50], sq)).toBe(5);
    expect(distanceToPath([-5, 50], sq, false)).toBeCloseTo(Math.hypot(5, 50));
    expect(loopGap(box(0, 0, 300, 40), 30)).toBe(40);
    expect(
      loopGap(
        [
          [0, 0],
          [100, 100],
          [100, 0],
          [0, 100],
        ],
        10,
      ),
    ).toBe(0);
  });
});

describe('reachFrom', () => {
  const outline = box(0, 0, 400, 200);

  it('covers open ground', () => {
    const got = reachFrom({ outline, radius: 10 }, [50, 100]);
    expect(got.share).toBe(1);
    expect(got.has([380, 100])).toBe(true);
    expect(got.has([600, 100])).toBe(false);
  });

  it('stops at walls, islands, and gaps too narrow', () => {
    const wall = (to: number) => [{ from: [200, 0] as Point, to: [200, to] as Point }];
    const shut = reachFrom({ outline, radius: 10, walls: wall(185) }, [50, 100]);
    expect(shut.share).toBeCloseTo(0.5, 1);
    expect(shut.has([300, 100])).toBe(false);
    const open = reachFrom({ outline, radius: 10, walls: wall(150) }, [50, 100]);
    expect(open.has([300, 100])).toBe(true);
    const island = reachFrom(
      { outline, radius: 10, blocks: [box(150, 50, 250, 150)], posts: [{ at: [320, 100], r: 20 }] },
      [50, 100],
    );
    expect(island.share).toBe(1);
    expect(island.has([200, 100])).toBe(false);
    expect(island.has([320, 100])).toBe(false);
    expect(island.has([200, 25])).toBe(true);
  });
});

describe('routes', () => {
  const outline = box(0, 0, 400, 200);
  const wall = [{ from: [200, 0] as Point, to: [200, 140] as Point }];

  it('measures the way around obstacles', () => {
    const open = reachFrom({ outline, radius: 10 }, [55, 55]);
    expect(open.distance([355, 55])).toBe(300);
    expect(open.route([355, 55])).toEqual([
      [55, 55],
      [355, 55],
    ]);
    const bent = reachFrom({ outline, radius: 10, walls: wall }, [55, 55]);
    const way = bent.route([355, 55]);
    expect(way.length).toBeGreaterThan(2);
    expect(way.some((p) => p[1] > 140)).toBe(true);
    expect(bent.distance([355, 55])).toBeGreaterThan(350);
    expect(bent.distance([900, 55])).toBe(Infinity);
    expect(bent.route([900, 55])).toEqual([]);
  });

  it('starts and ends a route at the points given', () => {
    const got = reachFrom({ outline, radius: 10, walls: wall }, [5, 55]);
    const way = got.route([395, 55], 30);
    expect(way[0]).toEqual([5, 55]);
    expect(way[way.length - 1]).toEqual([395, 55]);
  });

  it('goes around slow ground', () => {
    const slow = [{ outline: box(150, 0, 250, 120), cost: 5 }];
    const got = reachFrom({ outline, radius: 10, slow }, [55, 55]);
    expect(got.has([205, 55])).toBe(true);
    expect(got.route([355, 55]).some((p) => p[1] > 120)).toBe(true);
  });
});

describe('generated layouts', () => {
  it('makes golf holes with a way from tee to cup', () => {
    const hole = (r: Random) => {
      const y = r.int(120, 420);
      const mid: Point[] = [
        [60, y],
        [r.int(300, 450), y],
        [r.int(550, 650), 540 - y],
        [840, 540 - y],
      ];
      const outline = corridor(mid, [160, 180, 180, 220]);
      const pond = roundCorners(randomLoop(r, [-60, -50, 60, 50], 8, 0.3), 30);
      const [px, py] = alongPath(mid, 0.5, 40);
      return {
        outline,
        tee: alongPath(mid, 0.08),
        cup: alongPath(mid, 0.92),
        blocks: [pond.map(([x, y]): Point => [x + px, y + py])],
      };
    };
    const way = (h: ReturnType<typeof hole>) =>
      reachFrom({ outline: h.outline, blocks: h.blocks, radius: 25 }, h.tee).route(h.cup);
    for (let i = 1; i <= 5; i++) {
      const made = generate<ReturnType<typeof hole> | null>(seed(i), {
        make: hole,
        playable: (h) => !!h && way(h).length >= 2 && way(h).length <= 5,
        fallback: null,
      });
      expect(made).not.toBeNull();
      expect(pathLength(way(made!))).toBeGreaterThan(500);
    }
  });

  it('makes race tracks with room between their sides', () => {
    const oval = box(100, 100, 900, 520);
    const roomy = (corners: Point[]) => {
      const track = raceTrack(corners, 100);
      return loopGap(track.points(), 300) >= 120 && track.bendAhead(0, track.length) < 1 / 60;
    };
    for (let i = 1; i <= 10; i++) {
      const corners = generate(seed(i), {
        make: (r) => randomLoop(r, [100, 100, 900, 520], 9, 0.7),
        playable: roomy,
        fallback: oval,
      });
      expect(corners).not.toBe(oval);
      for (const [x, y] of corners) {
        expect(x).toBeGreaterThanOrEqual(100);
        expect(x).toBeLessThanOrEqual(900);
        expect(y).toBeGreaterThanOrEqual(100);
        expect(y).toBeLessThanOrEqual(520);
      }
    }
  });

  it('makes boards where every goal can be reached', () => {
    const h = hexGrid(5);
    const home = h.at(0, 0);
    const board = generate(seed(), {
      make: (r) => {
        const goals = scatter(r, 4, { from: h.cells, gap: 4, apart: h.distance, taken: [home] });
        const rocks = r.shuffle(h.cells.filter((c) => c !== home && !goals.includes(c)));
        return { goals, rocks: rocks.slice(0, 25) };
      },
      playable: ({ goals, rocks }) => {
        const got = flood(h, home, (c) => !rocks.includes(c));
        return goals.length === 4 && goals.every((c) => got.includes(c));
      },
      fallback: { goals: [], rocks: [] },
    });
    expect(board.goals).toHaveLength(4);
  });
});
