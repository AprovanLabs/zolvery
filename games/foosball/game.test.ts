import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import {
  controls,
  footX,
  H,
  HOLD,
  LINEUP,
  MID,
  manId,
  manY,
  quick,
  R,
  RATE,
  RODS,
  receiver,
  rodOf,
  type State,
  slideFor,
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
    die: () => 1 + Math.floor(next() * 6),
    pick: (items) => items[Math.floor(next() * items.length)],
    shuffle: (items) => items.slice(),
  };
};
const random = seeded(11);
const copy = (s: State): State => JSON.parse(JSON.stringify(s));

const run = (s: State, n: number, input: unknown = null) => {
  for (let i = 0; i < n; i++) step(s, [input], random);
};
const until = (s: State, done: () => boolean, most = 400) => {
  for (let i = 0; i < most && !done(); i++) step(s, [], random);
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
const kick = (s: State, slope?: number) => {
  const c = counts(s);
  if (slope === undefined) c.taps++;
  else c.aims++;
  run(s, 1, controls({ push: 0 }, { ...c, slope }));
};
const pass = (s: State) => {
  const c = counts(s);
  c.alts++;
  run(s, 1, controls({ push: 0 }, c));
};
const give = (s: State, rod: number, k: number) => {
  const u = s.sides[RODS[rod].side].u;
  Object.assign(s.ball, {
    has: manId(rod, k),
    by: rod,
    side: RODS[rod].side,
    flight: '',
    to: -1,
    age: 10,
    fed: false,
    x: footX(rod),
    y: manY(rod, k, u),
    vx: 0,
    vy: 0,
  });
};
const drop = (s: State, x: number, y: number, vx = 0, vy = 0) =>
  Object.assign(s.ball, {
    has: -1,
    by: -1,
    side: -1,
    flight: '',
    to: -1,
    age: 20,
    idle: 0,
    x,
    y,
    vx,
    vy,
  });

/** Seat 0's middle forward has the ball with the way to goal clear. */
const chance = (goal = 5) => {
  const s = live(goal);
  const rod = LINEUP[0][3];
  s.sides[0].u = 0.5;
  s.sides[1].u = -1;
  give(s, rod, 1);
  return s;
};

describe('foosball', () => {
  it('slides every rod of a side together', async () => {
    const m = await play(game);
    const inputs: Json[][] = Array.from({ length: 80 }, () => [toPad({ y: 1 }), null]);
    await m.advance(inputs);
    expect(m.state.sides[0].u).toBe(1);
    expect(m.state.sides[1].u).toBe(0);
    for (const i of LINEUP[0]) expect(manY(i, 0, 1)).toBeGreaterThan(manY(i, 0, 0));
  });

  it('lets each outfield rod reach the whole width', () => {
    for (const i of LINEUP[0].slice(1))
      for (let y = R; y <= H - R; y += 5) {
        const gap = Math.min(
          ...RODS[i].men.map((_, k) => Math.abs(manY(i, k, slideFor(i, k, y)) - y)),
        );
        expect(gap).toBeLessThan(30);
      }
  });

  it('passes up the table and rewards a quick shot', () => {
    const s = live();
    const from = rodOf(s.ball.has);
    expect(RODS[from].rank).toBe(2);
    // Find a spot with a clear lane.
    for (let u = -1; u <= 1; u += 0.1) {
      const t = copy(s);
      t.sides[0].u = u;
      give(t, from, 1);
      const to = receiver(t, from);
      pass(t);
      expect(t.ball.flight).toBe('pass');
      until(t, () => t.ball.has >= 0);
      if (t.ball.has !== to) continue;
      expect(rodOf(to)).toBe(LINEUP[0][3]);
      expect(quick(t)).toBe(true);
      kick(t);
      expect(t.ball.flight).toBe('quick');
      return;
    }
    throw new Error('no pass got through');
  });

  it('aims a shot along a flick and bends one with a slide', () => {
    const a = chance();
    kick(a, -0.4);
    expect(a.ball.vx).toBeGreaterThan(0);
    expect(a.ball.vy).toBeLessThan(0);
    const b = chance();
    kick(b, 0.4);
    expect(b.ball.vy).toBeGreaterThan(a.ball.vy);

    const aimAfter = (push: number) => {
      const s = chance();
      s.sides[0].u = 0;
      give(s, LINEUP[0][3], 1);
      run(s, 6, toPad({ y: push }));
      return s.sides[0].aim;
    };
    expect(aimAfter(1) - aimAfter(-1)).toBeGreaterThan(80);
  });

  it('scores and gives the next ball to the other side', async () => {
    const s = chance();
    kick(s, 0);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    until(s, () => s.phase === 'play');
    expect(s.ball.side).toBe(1);
    expect(s.ball.has).toBeGreaterThanOrEqual(0);

    const end = chance(3);
    end.scores = [2, 0];
    kick(end, 0);
    const m = await play<typeof game>({ ...game, setup: () => end });
    await m.advance(Array.from({ length: 40 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('shoots by itself when the ball is held too long', () => {
    const s = live();
    run(s, HOLD + 1);
    expect(s.ball.has).toBe(-1);
    expect(s.ball.flight).toBe('shot');
  });

  it('brings a ball at rest anywhere back into play', () => {
    const s = live();
    s.sides[0].u = 0.7;
    s.sides[1].u = -0.6;
    const spots = [
      [60, 60],
      [W - 60, H - 60],
      [R, 150],
      [W - R, H - 150],
      [W / 2, R],
      [110, H - R],
      [280, 200],
      [450, 300],
      [560, 450],
      [800, 140],
    ];
    for (const [x, y] of spots) {
      drop(s, x, y);
      until(s, () => s.ball.has >= 0, RATE * 6);
    }
  });

  it('keeps fast balls on the table', () => {
    const r = seeded(5);
    const s = live();
    let out = 0;
    for (let i = 0; i < 30; i++) {
      drop(
        s,
        100 + r.next() * 700,
        50 + r.next() * 500,
        r.next() * 2400 - 1200,
        r.next() * 2400 - 1200,
      );
      for (let n = 0; n < 100 && s.phase === 'play' && s.ball.has < 0; n++) {
        step(s, [], r);
        const { x, y } = s.ball;
        if (y < 0 || y > H || (Math.abs(y - MID) > 120 && (x < 0 || x > W))) out++;
      }
      if (s.phase !== 'play') until(s, () => s.phase === 'play');
    }
    expect(out).toBe(0);
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '3' } });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
    expect(JSON.stringify(m.state).length).toBeLessThan(2000);
  });
});
