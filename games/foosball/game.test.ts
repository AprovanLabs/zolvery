import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  controls,
  D,
  H,
  inReach,
  LINEUP,
  MID,
  manY,
  PLAIN,
  pace,
  RODS,
  restX,
  rodNear,
  STALE,
  type State,
  slideFor,
  staleLeft,
  start,
  step,
  W,
} from './table';

const seeded = (n: number): Random => {
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1,
    pick: (items) => items[0],
    shuffle: (items) => items.slice(),
  };
};
const random = seeded(11);

const run = (s: State, n: number, input: unknown = null) => {
  for (let i = 0; i < n; i++) step(s, [input], random);
};
const until = (s: State, done: () => boolean, most = 400, input: unknown = null) => {
  for (let i = 0; i < most && !done(); i++) step(s, [input], random);
  expect(done()).toBe(true);
};
const live = (goal = 5) => {
  const s = start(goal, random);
  until(s, () => s.phase === 'play');
  return s;
};
const counts = (s: State) => {
  const { taps, alts, aims } = s.sides[0];
  return { taps, alts, aims };
};
/** Kicks and returns the ball's velocity as it leaves the foot. */
const kick = (s: State, slope = 0, power = PLAIN) => {
  const c = counts(s);
  c.aims++;
  until(s, () => s.kicked, 20, controls({ push: 0 }, { ...c, slope, power }));
  return { vx: s.ball.vx, vy: s.ball.vy };
};
const drop = (s: State, x: number, y: number, vx = 0, vy = 0) =>
  Object.assign(s.ball, { x, y, vx, vy, by: -1, side: -1, flow: 0, age: 20, idle: 0, stale: 0 });

const FORWARD = LINEUP[0][3];
/** The ball in front of seat 0's middle forward, with the way to goal clear. */
const chance = (goal = 5, off = 0) => {
  const s = live(goal);
  s.sides[0].u = 0.6;
  s.sides[1].u = -1;
  drop(s, restX(FORWARD), manY(FORWARD, 1, 0.6) + off);
  return s;
};

describe('foosball', () => {
  it('slides every rod of a side together', async () => {
    const m = await play(game);
    const inputs: Json[][] = Array.from({ length: 40 }, () => [toPad({ y: 1 }), null]);
    await m.advance(inputs);
    expect(m.state.sides[0].u).toBe(1);
    expect(m.state.sides[1].u).toBe(0);
    for (const i of LINEUP[0]) expect(manY(i, 0, 1)).toBeGreaterThan(manY(i, 0, 0));
  });

  it('lets each outfield rod reach across the table', () => {
    for (const i of LINEUP[0].slice(1))
      for (let y = 40; y <= H - 40; y += 10) {
        const gap = Math.min(
          ...RODS[i].men.map((_, k) => Math.abs(manY(i, k, slideFor(i, k, y)) - y)),
        );
        expect(gap).toBeLessThan(D);
      }
  });

  it('serves the ball within reach', () => {
    const s = live();
    run(s, 20);
    expect(inReach(s, LINEUP[0][2])).toBe(true);
  });

  it('sends the ball faster with a harder kick', () => {
    const soft = kick(chance(), 0, 0);
    const hard = kick(chance(), 0, 3);
    expect(soft.vx).toBeGreaterThan(300);
    expect(hard.vx).toBeGreaterThan(soft.vx * 2);
  });

  it('sends the ball along the angle of the kick', () => {
    expect(Math.abs(kick(chance(), 0).vy)).toBeLessThan(20);
    expect(kick(chance(), -0.5).vy).toBeLessThan(-300);
    expect(kick(chance(), 0.5).vy).toBeGreaterThan(300);
    // Meeting it off center turns it too.
    expect(kick(chance(5, 15)).vy).toBeGreaterThan(100);
  });

  it('angles a plain kick the way the keys push', () => {
    const s = chance();
    s.sides[0].u = 0;
    drop(s, restX(FORWARD), manY(FORWARD, 1, 0));
    until(s, () => s.kicked, 20, controls({ push: 1 }, { ...counts(s), taps: 1 }));
    expect(s.ball.vy).toBeGreaterThan(200);
  });

  it('kicks a ball that lies behind the rod', () => {
    const s = chance();
    drop(s, RODS[FORWARD].x - 32, s.ball.y);
    expect(kick(s).vx).toBeGreaterThan(800);
  });

  it('bounces off a standing player and stays loose', () => {
    const s = live();
    const keeper = LINEUP[1][0];
    drop(s, RODS[keeper].x - 60, MID, 900, 0);
    until(s, () => s.hit > 0, 20);
    expect(s.ball.by).toBe(keeper);
    expect(s.ball.vx).toBeLessThan(-200);
    const x = s.ball.x;
    run(s, 10);
    expect(s.ball.x).toBeLessThan(x - 20);
  });

  it('knocks the ball aside when a player slides into it', () => {
    const s = live();
    drop(s, RODS[FORWARD].x, manY(FORWARD, 1, 0) + D + 6);
    run(s, 8, toPad({ y: 1 }));
    expect(s.ball.y).toBeGreaterThan(MID + D + 15);
  });

  it('cushions a pass at the next rod', () => {
    const s = live();
    const from = LINEUP[0][0];
    s.sides[0].u = 1;
    drop(s, restX(from), manY(from, 0, 1));
    const to = LINEUP[0][1];
    kick(s, (manY(to, 0, 1) - s.ball.y) / (RODS[to].x - s.ball.x), 0);
    until(s, () => s.ball.by === to, 60);
    expect(pace(s.ball)).toBeLessThan(250);
  });

  it('scores and serves to the other side', async () => {
    const s = chance();
    kick(s, (MID + 40 - s.ball.y) / (W - s.ball.x));
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    until(s, () => s.phase === 'play');
    expect(rodNear(s.ball.x)).toBe(LINEUP[1][2]);

    const end = chance(3);
    end.scores = [2, 0];
    kick(end, (MID + 40 - end.ball.y) / (W - end.ball.x));
    const m = await play<typeof game>({ ...game, setup: () => end });
    await m.advance(Array.from({ length: 40 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('brings a ball at rest back within reach', () => {
    for (const [x, y] of [
      [50, 50],
      [W - 50, H - 50],
      [218, 300],
      [W / 2, 14],
    ]) {
      const s = live();
      s.sides[0].u = 0.7;
      s.sides[1].u = -0.6;
      drop(s, x, y);
      until(s, () => inReach(s, rodNear(s.ball.x)), 240);
    }
  });

  it('rolls an unplayed ball over to the other side after a countdown', () => {
    const s = live();
    expect(staleLeft(s)).toBe(-1);
    s.ball.stale = STALE - 30;
    expect(staleLeft(s)).toBe(30);
    run(s, 150);
    expect(RODS[rodNear(s.ball.x)].side).toBe(1);
  });

  it('lets a computer player score on an open goal', () => {
    const s = chance(3);
    s.scores = [2, 0];
    for (let i = 0; i < 200 && !s.over; i++) step(s, [choose(s, 0, 'hard')], random);
    expect(s.scores[0]).toBe(3);
    expect(JSON.stringify(s).length).toBeLessThan(2000);
  });
});
