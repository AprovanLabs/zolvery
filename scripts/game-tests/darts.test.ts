import { expect, it } from 'vitest';
import { driftAt, type Point, type Random, type Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { type Hit, hitAt, spotFor } from '../../games/darts/board';
import { choose } from '../../games/darts/bot';
import { start, toss } from '../../games/darts/leg';
import { WAVER, WAVES } from '../../games/darts/target';

const wander = (t: number, seed: number) => driftAt(t, seed, WAVES);
const seeded = (n: number): Random => chance(n.toString(16).padStart(64, '0'));
const T20: Hit = { n: 20, times: 3 };
const BULL: Hit = { n: 25, times: 2 };
const same = (a: Hit, b: Hit) => a.n === b.n && a.times === b.times;

function rate(h: Hit, n: number, dart: () => Point) {
  let hits = 0;
  for (let i = 0; i < n; i++) if (same(hitAt(dart()), h)) hits++;
  return hits / n;
}

/** A player who watches the mark and lets go as it nears `h`, off by about `error` seconds. */
function player(h: Hit, error: number, random: Random): Point {
  const [x, y] = spotFor(h);
  const seed = random.int(0, 99);
  const t0 = random.next() * 100;
  const at = (t: number): Point => {
    const w = wander(t, seed);
    return [x + w[0] * WAVER, y + w[1] * WAVER];
  };
  let release = t0 + 6;
  for (let t = 0.4; t < 6; t += 1 / 60) {
    const m = at(t0 + t);
    const o = at(t0 + t - 0.05);
    const vx = (m[0] - o[0]) / 0.05;
    const vy = (m[1] - o[1]) / 0.05;
    const rx = x - m[0];
    const ry = y - m[1];
    const soon = (rx * vx + ry * vy) / (vx * vx + vy * vy || 1e-9);
    if (soon < -0.01 || soon > 0.1) continue;
    if (Math.hypot(rx - vx * soon, ry - vy * soon) < 8 * (1 + Math.max(0, t - 1) * 0.4)) {
      const off =
        Math.sqrt(-2 * Math.log(1 - random.next())) * Math.cos(2 * Math.PI * random.next());
      release = t0 + t + Math.max(0, soon) + off * error;
      break;
    }
  }
  return at(release);
}

it('makes trebles and the bull hard to hit, and rewards steadier timing', () => {
  const random = seeded(1);
  const blind = rate(T20, 2000, () => {
    const [x, y] = spotFor(T20);
    const w = wander(random.next() * 100, random.int(0, 99));
    return [x + w[0] * WAVER, y + w[1] * WAVER];
  });
  const loose = rate(T20, 1000, () => player(T20, 0.11, random));
  const good = rate(T20, 1000, () => player(T20, 0.055, random));
  const bull = rate(BULL, 1000, () => player(BULL, 0.055, random));
  expect(blind).toBeLessThan(0.1);
  expect(good).toBeGreaterThan(loose + 0.08);
  expect(good).toBeGreaterThan(0.25);
  expect(good).toBeLessThan(0.5);
  expect(bull).toBeGreaterThan(0.15);
  expect(bull).toBeLessThan(good);
});

it('plays better on harder levels and finishes legs', () => {
  const random = seeded(2);
  const darts = (level: Strength) => {
    let n = 0;
    let out = 0;
    for (let i = 0; i < 100; i++) {
      const s = start(1, 301, true);
      while (!s.over) {
        toss(s, choose(s, level, random));
        n++;
      }
      if (s.scores[0] === 0) out++;
    }
    expect(out).toBeGreaterThan(90);
    return n / 100;
  };
  const [easy, medium, hard] = [darts('easy'), darts('medium'), darts('hard')];
  expect(medium).toBeLessThan(easy - 5);
  expect(hard).toBeLessThan(medium - 2);
  expect(hard).toBeGreaterThan(10);

  const trebles = rate(T20, 3000, () => choose(start(2, 501, true), 'hard', random));
  expect(trebles).toBeGreaterThan(0.25);
  expect(trebles).toBeLessThan(0.4);
});
