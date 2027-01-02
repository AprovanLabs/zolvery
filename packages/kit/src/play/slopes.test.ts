import { describe, expect, it } from 'vitest';
import { type ArenaPiece, arenaMaps } from './arenamap';
import { type Arena, arena, inPolygon, type Point, toShot } from './physics';
import { rollTerrain } from './rollterrain';
import { type Slope, slopeField, slopeOutline } from './slopes';

const flat = (more = {}) =>
  arena({ width: 960, height: 600, radius: 17, reach: 1500, glide: 3.2, cushion: 0.15, ...more });
const roll = (a: Arena, from: Point, x: number, y: number, d: number) =>
  a.roll([from], 0, toShot(x, y, a.powerFor(d) / 1000)).spots[0]!;
const far = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const ramp: Slope = { shape: 'ramp', from: [400, 300], to: [560, 300], r: 90, fall: [0, 1] };

describe('slopes', () => {
  it('bends a body downhill, and a soft shot more than a hard one', () => {
    const f = slopeField([ramp]);
    const a = f.over(flat());
    const off = (d: number) => {
      const way = f.path(a, [[200, 300]], 0, toShot(1, 0, a.powerFor(d) / 1000));
      return way.points.find((p) => p[0] >= 600)![1] - 300;
    };
    expect(off(500)).toBeGreaterThan(10);
    expect(off(1400)).toBeGreaterThan(0);
    expect(off(1400)).toBeLessThan(off(500));
  });

  it('sheds bodies off a steep hill and gathers them in a bowl', () => {
    const hill = slopeField([{ shape: 'hill', from: [480, 300], r: 100, steep: 1.3 }]);
    const off = roll(hill.over(flat()), [280, 330], 1, 0, 200);
    expect(hill.at(off[0], off[1])).toBeNull();

    const bowl = slopeField([{ shape: 'bowl', from: [480, 300], r: 110, steep: 0.9 }]);
    const end = roll(bowl.over(flat()), [280, 360], 1, 0, 200);
    expect(end[1]).toBeLessThan(350);
  });

  it('pulls the same way its zones push', () => {
    for (const shape of ['hill', 'bowl', 'ramp'] as const) {
      const f = slopeField([{ shape, from: [400, 250], to: [520, 330], r: 100, steep: 1 }]);
      let n = 0;
      for (let x = 290; x < 640; x += 13)
        for (let y = 140; y < 450; y += 13) {
          const [px, py] = f.pull(x, y);
          if (!px && !py) continue;
          const z = f.zones.findLast((o) => inPolygon(o.outline, x, y));
          if (!z?.push) continue;
          n++;
          expect(px * z.push[0] + py * z.push[1]).toBeGreaterThan(0.9);
        }
      expect(n).toBeGreaterThan(100);
    }
  });

  it('outlines round and stretched slopes', () => {
    for (const p of slopeOutline({ shape: 'hill', from: [100, 100], r: 50 }))
      expect(far(p, [100, 100])).toBeCloseTo(50);
    const xs = slopeOutline(ramp).map((p) => p[0]);
    expect(Math.min(...xs)).toBeCloseTo(310);
    expect(Math.max(...xs)).toBeCloseTo(650);
  });

  it('tells whether a way crosses a slope', () => {
    const f = slopeField([ramp]);
    expect(f.crosses([480, 100], [480, 500])).toBe(true);
    expect(f.crosses([100, 450], [800, 450])).toBe(false);
    expect(f.crosses([100, 400], [800, 400], 20)).toBe(true);
  });

  it('aims across slopes', () => {
    const f = slopeField([{ ...ramp, steep: 1.2 }]);
    const a = f.over(flat());
    const from: Point = [200, 280];
    const to: Point = [720, 300];
    const straight = roll(a, from, 520, 20, 520);
    expect(far(straight, to)).toBeGreaterThan(40);
    const stop = f.aim(a, from, to, { tries: 6 });
    expect(stop.cost).toBeGreaterThan(0);
    expect(far(a.roll([from], 0, stop.shot).spots[0]!, to)).toBeLessThan(15);
    const past = f.aim(a, from, to, { carry: 150, tries: 6 });
    expect(past.miss).toBeLessThan(10);
    expect(f.aim(a, [100, 500], [300, 500]).cost).toBe(0);
  });

  it('banks around an obstacle', () => {
    const f = slopeField([
      { shape: 'ramp', from: [420, 220], to: [540, 220], r: 80, fall: [0, 1], steep: 1.6 },
    ]);
    const a = f.over(flat({ posts: [{ at: [480, 320], r: 18 }] }));
    const from: Point = [250, 320];
    const to: Point = [710, 320];
    expect(a.clear([from], from, to, [0])).toBe(false);
    const b = f.bank(a, from, to, { carry: 60 });
    expect(b.miss).toBeLessThan(30);
    const way = f.path(a, [from], 0, b.shot);
    expect(way.hit).toBe(false);
    expect(Math.min(...way.points.map((p) => p[1]))).toBeLessThan(290);
    expect(slopeField([]).bank(a, from, to).miss).toBe(Infinity);
  });

  it('traces a path up to what it hits', () => {
    const f = slopeField([]);
    const a = f.over(flat());
    const way = f.path(
      a,
      [
        [100, 300],
        [400, 300],
      ],
      0,
      toShot(1, 0, 0.8),
    );
    expect(way.body).toBe(1);
    expect(way.length).toBeCloseTo(266, -1);
    expect(way.normal[0]).toBeCloseTo(-1);
  });
});

describe('rolling terrain', () => {
  const pieces: ArenaPiece[] = [
    { kind: 'wall', ax: 400, ay: 150, bx: 400, by: 450, r: 40 },
    { kind: 'rock', ax: 700, ay: 300, bx: 700, by: 300, r: 30 },
    { kind: 'mud', ax: 150, ay: 100, bx: 150, by: 500, r: 60 },
  ];
  const maps = arenaMaps({
    court: { width: 960, height: 600 },
    radius: 17,
    symmetry: 'none',
    fixed: { one: pieces },
  });
  const t = rollTerrain(maps.of(maps.fixed('one')), { bounce: { wall: 0.7 } });
  const a = flat(t);

  it('stops bodies at obstacles and keeps them out', () => {
    expect(roll(a, [250, 300], 1, 0, 1400)[0]).toBeLessThan(345);
    expect(roll(a, [850, 300], -1, 0, 600)[0]).toBeGreaterThan(745);
    for (let x = 370; x <= 430; x += 10) expect(a.free([], [x, 300])).toBe(false);
    expect(t.posts.find((p) => p.at[0] === 400)?.bounce).toBe(0.7);
    expect(t.posts.find((p) => p.at[0] === 700)?.bounce).toBeUndefined();
  });

  it('slows bodies in mud', () => {
    const open = flat();
    expect(roll(a, [120, 300], 0, 1, 200)[1]).toBeLessThan(roll(open, [120, 300], 0, 1, 200)[1]);
  });
});
