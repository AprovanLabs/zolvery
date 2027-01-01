import { describe, expect, it } from 'vitest';
import { type Json, type Random, type Strength, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import { tableSounds } from './sounds';
import {
  at,
  clock,
  depth,
  H,
  HOLD,
  holdLeft,
  MID,
  R,
  RATE,
  SERVE,
  type State,
  serve,
  start,
  step,
  table,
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
  for (let i = 0; i < n; i++) step(s, [input, null], random);
};
/** A match under way with the puck in seat 0's half and seat 1 out of the way. */
function open(goal = 3) {
  const s = start(goal, random);
  serve(s, 0, random);
  s.m[1] = table.place({ x: at(1, 100), y: 80 });
  run(s, 60);
  expect(s.phase).toBe('play');
  return s;
}

describe('air hockey', () => {
  it('plays to 7 unless told otherwise', async () => {
    const m = await play(game);
    expect(m.state.goal).toBe(7);
    const inputs: Json[][] = Array.from({ length: 40 }, () => []);
    inputs[0][0] = toPad({ x: 250, y: 150, pointing: true });
    await m.advance(inputs);
    expect(m.state.m[0].x).toBeCloseTo(250, 0);
    expect(m.state.m[0].y).toBeCloseTo(150, 0);
  });

  it('scores, serves to the other side, and ends at the target', async () => {
    const s = open();
    s.puck = { x: 800, y: MID, vx: 1200, vy: 0 };
    run(s, 20);
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('goal');
    run(s, 90);
    expect(s.phase).toBe('ready');
    expect(s.half).toBe(1);
    expect(depth(1, s.puck.x)).toBe(SERVE);

    const end = open();
    end.scores = [2, 0];
    end.puck = { x: 900, y: MID, vx: 1200, vy: 0 };
    const m = await play<typeof game>({ ...game, setup: () => end });
    await m.advance(Array.from({ length: 15 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('calls a goal off the rail a bank shot', () => {
    const s = open();
    const aim = table.bank({ x: W, y: MID + 40 }, -1);
    const d = Math.hypot(W - 400, aim - 200);
    s.puck = { x: 400, y: 200, vx: ((W - 400) / d) * 1400, vy: ((aim - 200) / d) * 1400 };
    s.by = 0;
    s.age = 0;
    run(s, 90);
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('bank');
  });

  it('lunges through the puck with keys', () => {
    const s = open();
    s.m[0] = table.place({ x: 180, y: MID });
    run(s, 10, toPad({ taps: 1 }));
    expect(s.by).toBe(0);
    expect(s.puck.vx).toBeGreaterThan(1000);
  });

  it('drifts a stalled puck off the middle line and out of corners', () => {
    const s = open();
    s.m[0] = table.place({ x: 100, y: MID });
    s.puck = table.rest({ x: W / 2 - 5, y: MID });
    run(s, 90);
    expect(Math.abs(s.puck.x - W / 2)).toBeGreaterThan(50);
    s.puck = table.rest({ x: 45, y: 45 });
    s.slow = 0;
    run(s, 120);
    expect(table.offRail(s.puck).gap).toBeGreaterThan(60);
    s.puck = table.rest({ x: 300, y: H - R });
    run(s, 120);
    expect(table.offRail(s.puck).gap).toBeGreaterThan(60);
  });

  it('passes over a puck held too long, after a countdown', () => {
    const s = open();
    s.held = 0;
    run(s, 3 * RATE);
    expect(holdLeft(s)).toBe(-1);
    run(s, 2 * RATE);
    expect(holdLeft(s)).toBe(2 * RATE);
    run(s, (HOLD - 5) * RATE);
    expect(s.call).toBe('held');
    run(s, 70);
    expect(s.half).toBe(1);
    expect(s.scores).toEqual([0, 0]);
  });

  it('goes to overtime when level', () => {
    const s = open();
    s.clock = 1;
    run(s, 3);
    expect(s.extra).toBe(true);
    s.puck = { x: 900, y: MID, vx: 1200, vy: 0 };
    run(s, 15);
    expect(clock.end(s)?.winners).toEqual([0]);
  });

  it('lets every computer player score from anywhere in its half', () => {
    for (const level of ['easy', 'medium', 'hard'] as Strength[])
      for (const [x, y] of [
        [300, 280],
        [200, 120],
        [400, 480],
        [130, 400],
      ]) {
        const s = open();
        s.puck = table.rest({ x, y });
        for (let i = 0; i < HOLD * RATE && s.puck.x < W / 2 + R; i++)
          step(s, [choose(s, 0, level), null], random);
        expect(s.puck.x, `${level} from ${x},${y}`).toBeGreaterThan(W / 2);
      }
  });

  it('plays out between computers, with sounds', () => {
    const r = seeded(5);
    const s = start(3, r);
    const { sounds } = tableSounds(0);
    const heard = new Set<string>();
    while (!s.over) {
      const was: State = { ...s, scores: [...s.scores], lunge: [...s.lunge] };
      step(s, [choose(s, 0, 'hard'), choose(s, 1, 'easy')], r);
      for (const [name, f] of Object.entries(sounds)) if (f?.(was, s)) heard.add(name);
    }
    expect(JSON.stringify(s).length).toBeLessThan(1500);
    for (const name of ['clack', 'knock', 'drop', 'score']) expect(heard).toContain(name);
  });

  it('makes harder computers stronger', () => {
    let won = 0;
    for (let i = 1; i <= 4; i++) {
      const r = seeded(i * 977);
      const s = start(4, r);
      const side = i % 2;
      while (!s.over)
        step(
          s,
          [0, 1].map((k) => choose(s, k, k === side ? 'hard' : 'easy')),
          r,
        );
      if (s.scores[side] > s.scores[1 - side]) won++;
    }
    expect(won).toBeGreaterThanOrEqual(3);
  });
});
