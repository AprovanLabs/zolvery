import { describe, expect, it } from 'vitest';
import { type Mallet, malletTable } from './mallet';
import { readPad, toPad } from './pad';

const t = malletTable({ width: 1000, height: 560, corner: 80, mouth: 110, puck: 20, mallet: 34 });
const point = (x: number, y: number) => readPad(toPad({ x, y, pointing: true }));

/** Swings a mallet right through a puck, updating the pointer every `every` steps. */
function swing(v: number, off = 0, every = 1) {
  const m = t.place({ x: 150, y: 280 + off });
  const b = t.rest({ x: 300, y: 280 });
  let pad = point(m.x, m.y);
  let hit = -1;
  for (let i = 1; i < 90 && hit < 0; i++) {
    if (i % every === 0) pad = point(150 + (v * i) / 60, m.y);
    hit = t.step(b, [m], [pad]).by;
  }
  expect(hit).toBe(0);
  return b;
}

describe('malletTable', () => {
  it('follows the pointer within its own half', () => {
    const m = [t.place({ x: 100, y: 280 }), t.place({ x: 900, y: 280 })];
    for (let i = 0; i < 30; i++) t.idle(m, [point(300, 200), point(100, 400)]);
    expect(m[0].x).toBeCloseTo(300, 0);
    expect(m[0].y).toBeCloseTo(200, 0);
    expect(m[1].x).toBeCloseTo(534, 0);
    for (let i = 0; i < 10; i++) t.idle(m, [readPad(toPad({ y: 1 }))]);
    expect(m[0].y).toBeGreaterThan(300);
  });

  it('gives the puck the speed and angle of the strike', () => {
    const slow = swing(500);
    const fast = swing(1000);
    expect(slow.vx).toBeCloseTo(700, -2);
    expect(fast.vx).toBeCloseTo(1400, -2);
    expect(Math.abs(fast.vy)).toBeLessThan(1);
    expect(swing(800, 25).vy).toBeLessThan(-200);
    expect(swing(800, -25).vy).toBeGreaterThan(200);
  });

  it('strikes evenly when pointer updates come every few steps', () => {
    expect(Math.abs(swing(800, 0, 3).vx - swing(800).vx)).toBeLessThan(200);
    expect(Math.abs(swing(800, 0, 2).vx - swing(800).vx)).toBeLessThan(200);
  });

  it('never lets a fast puck or mallet pass through', () => {
    const quick = malletTable({
      width: 1000,
      height: 560,
      puck: 10,
      mallet: 15,
      rate: 20,
      speed: 8000,
      fastest: 6000,
    });
    const m = quick.place({ x: 200, y: 280 });
    const b = { x: 400, y: 280, vx: -6000, vy: 0 };
    expect(quick.step(b, [m], [null]).by).toBe(0);
    expect(b.x).toBeGreaterThan(m.x);
    const n = quick.place({ x: 100, y: 280 });
    const c = quick.rest({ x: 250, y: 280 });
    n.idle = 0;
    expect(quick.step(c, [n], [point(400, 280)]).by).toBe(0);
    expect(c.x).toBeGreaterThan(n.x);
    expect(c.vx).toBeGreaterThan(0);
  });

  it('banks off the rails and counts goals', () => {
    const crisp = malletTable({
      width: 1000,
      height: 560,
      mouth: 110,
      puck: 20,
      cushion: 1,
      drag: 0,
    });
    const aim = crisp.bank({ x: 1000, y: 280 }, -1);
    const d = Math.hypot(700, aim - 300);
    const b = { x: 300, y: 300, vx: (700 / d) * 1200, vy: ((aim - 300) / d) * 1200 };
    expect(crisp.crossing(b, 1000)).toBeCloseTo(280, 0);
    let rail = 0;
    let into = -1;
    for (let i = 0; i < 120 && into < 0; i++) {
      const got = crisp.step(b, [], []);
      rail = Math.max(rail, got.rail);
      into = got.into;
    }
    expect(rail).toBeGreaterThan(0);
    expect(into).toBe(1);
    expect(Math.abs(b.y - 280)).toBeLessThan(25);
  });

  it('frees a puck pinned against a rail', () => {
    const m = t.place({ x: 300, y: 150 });
    const b = t.rest({ x: 300, y: 20 });
    for (let i = 0; i < 40; i++) {
      t.step(b, [m], [readPad(t.toward(m, 300, 0, 900))]);
      expect(Math.hypot(b.x - m.x, b.y - m.y)).toBeGreaterThan(t.reach - 1);
    }
    expect(Math.abs(b.x - 300)).toBeGreaterThan(40);
  });

  it('keeps the puck on the table under wild play', () => {
    let n = 7;
    const rnd = () => {
      n = (n * 16807) % 2147483647;
      return n / 2147483647;
    };
    const m: Mallet[] = [t.place({ x: 100, y: 280 }), t.place({ x: 900, y: 280 })];
    let b = t.rest({ x: 300, y: 280 });
    let pads = [point(100, 280), point(900, 280)];
    for (let i = 0; i < 3000; i++) {
      if (i % 3 === 0) pads = [point(b.x + rnd() * 80 - 40, b.y), point(b.x, b.y + rnd() * 80)];
      const got = t.step(b, m, pads);
      if (got.into >= 0) {
        b = { x: 500, y: 100 + rnd() * 300, vx: rnd() * 2000 - 1000, vy: rnd() * 2000 - 1000 };
        m[0] = t.place({ x: 100, y: 280 });
        m[1] = t.place({ x: 900, y: 280 });
        continue;
      }
      expect(b.y).toBeGreaterThan(19);
      expect(b.y).toBeLessThan(541);
      if (Math.abs(b.y - 280) > 110) {
        expect(b.x).toBeGreaterThan(19);
        expect(b.x).toBeLessThan(981);
      }
    }
  });

  it('tells where a strike is possible', () => {
    expect(t.canStrike(0, { x: 300, y: 280 }, 1, 0)).toBe(true);
    expect(t.canStrike(0, { x: 30, y: 280 }, 1, 0)).toBe(false);
    expect(t.offRail({ x: 300, y: 30 })).toEqual({ gap: 10, nx: 0, ny: 1 });
    const closed = malletTable({ width: 400, height: 300, puck: 10 });
    const b = { x: 100, y: 150, vx: -600, vy: 0 };
    for (let i = 0; i < 20; i++) expect(closed.step(b, [], []).into).toBe(-1);
    expect(b.vx).toBeGreaterThan(0);
  });
});
