import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { at, H, isQuick, LINE, MID, MOUTH, type State, start, step, target, teamOf } from './rink';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const run = (s: State, n: number, input: unknown = null) => {
  for (let i = 0; i < n; i++) step(s, [input, null], random);
};
const until = (s: State, done: () => boolean) => {
  for (let i = 0; i < 300 && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const shoot = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, taps: s.taps[0] + 1 }));
const pass = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, altTaps: s.alts[0] + 1 }));
const put = (s: State, i: number, x: number, y: number) => {
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
};

/** Seat 0 has the puck and the other skaters stand out of the way. */
function open() {
  const s = start(3, random);
  until(s, () => s.phase === 'play');
  for (let i = 3; i < 6; i++) {
    put(s, i, 150 + i * 60, H - 40);
    s.p[i].cool = 999;
  }
  put(s, 0, 650, MID);
  run(s, 1);
  return s;
}

describe('hockey', () => {
  it('skates where the controls push', async () => {
    const m = await play(game);
    const on = m.state.team[0].on;
    const y = m.state.p[on].y;
    const inputs: Json[][] = Array.from({ length: 90 }, () => []);
    inputs[0][0] = toPad({ y: 1 });
    await m.advance(inputs);
    expect(m.state.p[on].y).toBeGreaterThan(y + 50);
  });

  it('passes to the chosen teammate and sets up a one-timer', () => {
    const s = open();
    put(s, 1, 650, 120);
    put(s, 2, 650, 460);
    pass(s, 0, 1);
    expect(s.flight).toBe('pass');
    expect(s.recv).toBe(2);
    expect(s.team[0].on).toBe(2);
    until(s, () => s.has === 2);
    expect(isQuick(s)).toBe(true);
    shoot(s);
    expect(s.flight).toBe('quick');
  });

  it('takes a one-timer asked for during the pass', () => {
    const s = open();
    pass(s);
    shoot(s);
    until(s, () => s.flight === 'quick');
  });

  it('lets a defender cut off a pass', () => {
    const s = open();
    put(s, 1, 650, 80);
    put(s, 3, 650, 180);
    s.p[3].cool = 0;
    s.team[1].on = 3;
    s.team[1].lock = 99;
    run(s, 1, toPad({ x: 650, y: 80, pointing: true, altTaps: 1 }));
    until(s, () => s.has >= 0);
    expect(s.has).toBe(3);
  });

  it('scores in the open corner and hands the puck over', () => {
    const s = open();
    s.k[1].y = MID - 40;
    run(s, 1, toPad({ x: target(0), y: MID + 50, pointing: true, taps: 1 }));
    expect(s.team[0].aim).toBeGreaterThan(MID);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    until(s, () => s.phase === 'ready');
    expect(teamOf(s.has)).toBe(1);
  });

  it('saves a shot straight at the goalie', () => {
    const s = open();
    s.has = -1;
    s.flight = 'shot';
    s.age = 0;
    s.puck = { x: target(0) - 200, y: MID, vx: 900, vy: 0 };
    until(s, () => s.flight !== 'shot');
    expect(s.scores).toEqual([0, 0]);
    expect(s.side).toBe(1);
  });

  it('keeps a wide shot in play', () => {
    const s = open();
    s.has = -1;
    s.flight = 'shot';
    s.puck = { x: target(0) - 150, y: MID - MOUTH - 60, vx: 900, vy: 0 };
    run(s, 30);
    expect(s.scores).toEqual([0, 0]);
    expect(s.puck.vx).toBeLessThan(0);
  });

  it('wins the puck with a check', () => {
    const s = open();
    put(s, 3, 740, MID);
    s.p[3].cool = 0;
    s.team[1].on = 3;
    s.safe = 0;
    for (let i = 0; i < 12; i++) step(s, [null, toPad({ x: -1, taps: 1 })], random);
    expect(s.has).toBe(3);
  });

  it('switches to the skater nearest the puck, then round the team', () => {
    const s = open();
    const t = s.team[1];
    t.on = 3;
    put(s, 3, 200, 100);
    put(s, 4, 300, 400);
    put(s, 5, 800, MID);
    const swap = (pick?: number) =>
      step(s, [null, toPad({ swapTaps: s.swaps[1] + 1, pick })], random);
    swap();
    expect(t.on).toBe(5);
    swap();
    expect(t.on).toBe(3);
    swap();
    expect(t.on).toBe(4);
    run(s, 60);
    expect(t.on).toBe(4);
    swap(5);
    expect(t.on).toBe(5);
    swap(1);
    expect(t.on).toBe(5);
  });

  it('passes to a teammate picked by hand', () => {
    const s = open();
    run(s, 1, toPad({ swapTaps: 1 }));
    expect(s.has).toBe(0);
    run(s, 1, toPad({ swapTaps: 2, pick: 2 }));
    expect(s.recv).toBe(2);
  });

  it('ends on the winning goal', async () => {
    const s = open();
    s.scores = [2, 0];
    s.has = -1;
    s.k[1] = { x: at(1, LINE + 30), y: MID - 50, lag: 99 };
    s.flight = 'shot';
    s.puck = { x: target(0) - 100, y: MID + 40, vx: 900, vy: 0 };
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 20 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('goes to overtime when tied and ends when someone leads', () => {
    const s = open();
    s.clock = 1;
    run(s, 3);
    expect(s.extra).toBe(true);
    expect(s.over).toBe(false);
    const t = open();
    t.scores = [0, 1];
    t.clock = 1;
    run(t, 3);
    expect(t.over).toBe(true);
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '3' } });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
