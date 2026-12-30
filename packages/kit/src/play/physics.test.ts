import { fileURLToPath } from 'node:url';
import { createSandbox } from '@aprovan/rules-sandbox';
import { describe, expect, it } from 'vitest';
import { buildKit, compileGame } from '../compile';
import { chance } from '../runtime/chance';
import { sandboxRules } from '../runtime/rules';
import { play } from '../test';
import {
  type ArenaOptions,
  arena,
  checkShot,
  inPolygon,
  outlineWalls,
  type Point,
  remember,
  replays,
  type Shot,
  type Spots,
  toShot,
  wobble,
} from './physics';

const box = (o: Partial<ArenaOptions> = {}) =>
  arena({ width: 2000, height: 400, radius: 10, reach: 1500, ...o });
const square = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

describe('arena', () => {
  it('carries a body the distance its power promises', () => {
    const a = box();
    for (const d of [50, 300, 900, 1400]) {
      const p = a.powerFor(d);
      const r = a.roll([[100, 200]], 0, { x: 10000, y: 0, power: p });
      expect(Math.abs(r.spots[0]![0] - 100 - a.distanceFor(p))).toBeLessThan(d * 0.05 + 3);
      expect(Math.abs(a.distanceFor(p) - d)).toBeLessThan(d * 0.03 + 1);
    }
  });

  it('passes speed on in a collision and records the first hit', () => {
    const a = box();
    const spots: Spots = [
      [100, 200],
      [300, 200],
      [400, 200],
    ];
    const r = a.roll(spots, 0, toShot(1, 0, 0.7));
    expect(r.first).toBe(1);
    expect(r.hits[0]).toMatchObject({ body: 0, other: 1 });
    expect(r.spots[0]![0]).toBeLessThan(320);
    expect(r.spots[2]![0]).toBeGreaterThan(600);
    expect(spots[0]).toEqual([100, 200]);
  });

  it('draws back and follows through with spin', () => {
    const a = box();
    const at = (spin: number) =>
      a.roll(
        [
          [100, 200],
          [300, 200],
        ],
        0,
        toShot(1, 0, 0.6, spin),
      ).spots[0]![0];
    expect(at(-1)).toBeLessThan(at(0) - 50);
    expect(at(1)).toBeGreaterThan(at(0) + 50);
  });

  it('bounces off edges, walls, and posts without passing through', () => {
    const a = box({ walls: [{ from: [600, 0], to: [600, 400] }] });
    const r = a.roll([[100, 200]], 0, toShot(1, 0.1, 1));
    expect(r.spots[0]![0]).toBeLessThanOrEqual(590);
    expect(r.hits[0].other).toBe(-1);
    const b = box({ posts: [{ at: [400, 200], r: 30 }] });
    expect(b.roll([[100, 200]], 0, toShot(1, 0, 0.6)).spots[0]![0]).toBeLessThan(360);
    const c = arena({
      width: 400,
      height: 400,
      radius: 10,
      edges: 'none',
      walls: outlineWalls(square(50, 50, 300, 300)),
    });
    for (let i = 0; i < 20; i++) {
      const p = c.roll([[200, 200]], 0, toShot(i - 10.3, 7 - i * 0.9, 1)).spots[0]!;
      expect(inPolygon(square(59, 59, 282, 282), p[0], p[1])).toBe(true);
    }
  });

  it('drops bodies into holes, off open edges, and into water', () => {
    const a = box({ holes: [{ at: [500, 200], r: 20 }] });
    const r = a.roll([[100, 200]], 0, toShot(1, 0, 0.6));
    expect(r.spots[0]).toBeNull();
    expect(r.drops[0]).toMatchObject({ body: 0, hole: 0, zone: -1 });

    const cup = box({ holes: [{ at: [500, 200], r: 15, limit: 0.3 }] });
    expect(cup.roll([[100, 200]], 0, toShot(1, 0, 1)).drops).toHaveLength(0);
    const soft = { x: 10000, y: 0, power: cup.powerFor(450) };
    expect(cup.roll([[100, 200]], 0, soft).drops).toHaveLength(1);

    const open = box({ edges: 'open' });
    expect(open.roll([[1900, 200]], 0, toShot(1, 0, 0.5)).drops[0].hole).toBe(-1);

    const wet = box({ zones: [{ outline: square(400, 0, 100, 400), out: true }] });
    expect(wet.roll([[100, 200]], 0, toShot(1, 0, 0.8)).drops[0].zone).toBe(0);
  });

  it('slows on rough ground and drifts on slopes', () => {
    const all = square(0, 0, 2000, 400);
    const s = toShot(1, 0, 0.6);
    const sand = box({ zones: [{ outline: all, drag: 3 }] }).roll([[100, 200]], 0, s);
    expect(sand.spots[0]![0]).toBeLessThan(450);
    const slope = box({ zones: [{ outline: all, push: [0, 0.5] }] }).roll([[100, 200]], 0, s);
    expect(slope.spots[0]![1]).toBeGreaterThan(220);
    // A steep slope against a wall still comes to rest.
    const steep = box({ zones: [{ outline: all, push: [0, 2] }] }).roll([[100, 200]], 0, s);
    expect(steep.time).toBeLessThan(14);
  });

  it('records the same roll it plays', () => {
    const a = box();
    const spots: Spots = [
      [100, 200],
      [300, 210],
    ];
    const s = toShot(1, 0, 0.8);
    const r = a.roll(spots, 0, s, { record: true });
    expect(r.spots).toEqual(a.roll(spots, 0, s).spots);
    expect(r.track!.frames[0]).toEqual([100, 200, 300, 210]);
    expect(r.track!.frames.length).toBe(Math.round(r.time * r.track!.rate) + 1);
    expect(a.roll(spots, 0, s, { until: 0.5 }).time).toBeCloseTo(0.5);
  });

  it('casts, checks paths, and finds free spots', () => {
    const a = box({ holes: [{ at: [800, 200], r: 20 }] });
    const spots: Spots = [
      [100, 200],
      [300, 200],
    ];
    const c = a.cast(spots, 0, 1, 0);
    expect(c).toMatchObject({ body: 1, hole: -1, distance: 180 });
    expect(c.normal).toEqual([-1, 0]);
    expect(a.cast(spots, 1, 1, 0).hole).toBe(0);
    expect(a.cast(spots, 0, 0, -1).normal).toEqual([0, 1]);
    expect(a.clear(spots, [100, 200], [500, 200], [0])).toBe(false);
    expect(a.clear(spots, [100, 200], [900, 200], [0, 1])).toBe(true);
    expect(a.free(spots, [310, 200])).toBe(false);
    expect(a.free(spots, [310, 200], 1)).toBe(true);
    const p = a.place(spots, [300, 200]);
    expect(a.free(spots, p)).toBe(true);
    expect(Math.hypot(p[0] - 300, p[1] - 200)).toBeLessThan(30);
  });
});

describe('shots', () => {
  it('makes and checks whole-number shots', () => {
    expect(toShot(2, -1, 0.5)).toEqual({ x: 10000, y: -5000, power: 500 });
    expect(toShot(0, 1, 3, -0.5)).toEqual({ x: 0, y: 10000, power: 1000, spin: -50 });
    expect(checkShot({ x: 1, y: 2, power: 3, extra: 1 })).toEqual({ x: 1, y: 2, power: 3 });
    for (const bad of [
      null,
      5,
      { x: 0, y: 0, power: 10 },
      { x: 1.5, y: 0, power: 10 },
      { x: 1, y: 0, power: 0 },
      { x: 1, y: 0, power: 1001 },
      { x: 1, y: 0, power: 10, spin: 200 },
      { x: '1', y: 0, power: 10 },
    ])
      expect(() => checkShot(bad)).toThrow();
  });

  it('wobbles within bounds', () => {
    const r = chance('ab'.repeat(32));
    for (let i = 0; i < 50; i++) {
      const s = wobble(toShot(1, 0, 0.5, 0.5), r, 0.05, 0.1);
      expect(Math.abs(s.y / s.x)).toBeLessThanOrEqual(0.051);
      expect(Math.abs(s.power - 500)).toBeLessThanOrEqual(50);
      expect(s.spin).toBe(50);
    }
  });

  it('keeps only the latest replays', () => {
    const r = replays<{ seat: number }>();
    for (let i = 0; i < 5; i++) remember(r, { seat: i }, 3);
    expect(r).toEqual({ count: 5, recent: [{ seat: 2 }, { seat: 3 }, { seat: 4 }] });
  });
});

it('plays out identically in the sandbox', async () => {
  const options: ArenaOptions = {
    width: 800,
    height: 400,
    radius: 12,
    walls: [{ from: [600, 50], to: [650, 200] }],
    posts: [{ at: [200, 300], r: 20 }],
    holes: [{ at: [780, 20], r: 30 }],
    zones: [{ outline: square(0, 0, 300, 400), drag: 1.3, push: [0.2, 0.3] }],
  };
  const spots: Spots = [[100, 200]];
  for (let row = 0; row < 4; row++)
    for (let i = 0; i <= row; i++) spots.push([450 + row * 22, 200 + (i - row / 2) * 25]);
  const shot: Shot = toShot(1, 0.01, 1, 0.3);
  const kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
  const src = `import { defineGame, arena } from 'zolvery';
  const a = arena(${JSON.stringify(options)});
  export const game = defineGame({ name: 'A',
    setup: () => { const r = a.roll(${JSON.stringify(spots)}, 0, ${JSON.stringify(shot)});
      return { spots: r.spots, hits: r.hits.length, time: r.time }; },
    moves: {},
  });
  export default () => null;`;
  const out = await compileGame({ 'game.tsx': src }, kit);
  const m = await play(sandboxRules(await createSandbox(), out.rules));
  const r = arena(options).roll(spots, 0, shot);
  expect(r.hits.length).toBeGreaterThan(10);
  expect(m.state).toEqual({ spots: r.spots, hits: r.hits.length, time: r.time });
});
