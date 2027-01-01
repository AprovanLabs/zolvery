import { describe, expect, it } from 'vitest';
import { fixedSquad, type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import { action, behind, H, MID, type State, sport, start, step, TACKLES, TRY } from './pitch';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const run = (s: State, n: number, input: unknown = null, other: unknown = null) => {
  for (let i = 0; i < n; i++) step(s, [input, other], random);
};
const until = (s: State, done: () => boolean) => {
  for (let i = 0; i < 300 && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const press = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, taps: s.seats[0].taps + 1 }));
const pass = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, altTaps: s.seats[0].alts + 1 }));
const pick = (s: State, i: number) => run(s, 1, toPad({ swapTaps: s.seats[0].swaps + 1, pick: i }));
const put = (s: State, i: number, x: number, y: number) => {
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
};

/** Seat 0 has the ball in midfield and the defenders stand far off, unable to tackle. */
function open(seats = 2) {
  const s = start(3, random, seats);
  until(s, () => s.phase === 'play');
  put(s, 0, 500, MID);
  put(s, 1, 450, 480);
  put(s, 2, 400, 580);
  put(s, 3, 450, 160);
  for (let i = 4; i < 8; i++) {
    put(s, i, 900, 80 + (i - 4) * 150);
    s.p[i].cool = 999;
  }
  s.ball.safe = 0;
  s.ball.age = 40;
  run(s, 1);
  return s;
}

/** Puts defender 4, steered by seat 1, beside the carrier. */
function touch(s: State) {
  const c = s.p[s.ball.has];
  s.seats[1].on = 4;
  put(s, 4, c.x + 42, c.y);
  s.p[4].cool = 0;
  s.ball.safe = 0;
  run(s, 1);
}

describe('rugby', () => {
  it('runs where the controls push', async () => {
    const m = await play(game);
    const on = m.state.seats[0].on;
    const y = m.state.p[on].y;
    const inputs: Json[][] = Array.from({ length: 70 }, () => []);
    inputs[0][0] = toPad({ y: 1 });
    await m.advance(inputs);
    expect(m.state.p[on].y).toBeGreaterThan(y + 40);
  });

  it('passes backward and hands over control', () => {
    const s = open();
    pass(s, 0, 1);
    expect(s.ball.flight).toBe('pass');
    expect(s.ball.recv).toBe(1);
    expect(s.seats[0].on).toBe(1);
    until(s, () => s.ball.has === 1);
    expect(s.p[1].x).toBeLessThanOrEqual(s.top);
  });

  it('refuses a forward pass', () => {
    const s = open();
    for (const i of [1, 2, 3]) put(s, i, 600, 100 + i * 120);
    expect(behind(s, 1)).toBe(false);
    pick(s, 1);
    expect(s.ball.has).toBe(0);
    pass(s);
    expect(s.ball.has).toBe(0);
    expect(s.call).toBe('back');
  });

  it('lets a defender intercept a pass', () => {
    const s = open();
    put(s, 1, 500, 560);
    s.seats[1].on = 4;
    put(s, 4, 500, 450);
    s.p[4].cool = 0;
    pick(s, 1);
    until(s, () => s.ball.has >= 0);
    expect(s.ball.has).toBe(4);
    expect(s.call).toBe('pick');
    expect(s.kit.hold?.side).toBe(1);
  });

  it('rolls the ball to a teammate after a tackle and pushes the defense back', () => {
    const s = open();
    touch(s);
    expect(s.tackles).toBe(1);
    expect(s.roll).toBe(true);
    expect(s.ball.recv).not.toBe(0);
    until(s, () => s.set === 0);
    expect(s.ball.side).toBe(0);
    expect(s.p[4].x).toBeGreaterThanOrEqual(s.gate - 10);
  });

  it('turns the ball over on the fourth tackle', () => {
    const s = open();
    s.tackles = TACKLES - 1;
    touch(s);
    expect(s.ball.has).toBe(4);
    expect(s.tackles).toBe(0);
    expect(s.call).toBe('over');
    expect(s.phase).toBe('play');
    expect(action(s, 0)).toBe('Tackle');
  });

  it('turns the ball over when the possession clock runs out', () => {
    const s = open();
    s.kit.hold!.left = 30;
    pass(s, 0, 1);
    run(s, 20);
    expect(s.kit.hold!.left).toBe(9);
    run(s, 11);
    expect(s.ball.side).toBe(1);
    expect(s.call).toBe('clock');
  });

  it('beats a close defender with a sidestep', () => {
    const s = open();
    s.seats[1].on = 4;
    put(s, 4, 570, MID);
    s.p[4].cool = 0;
    press(s, 0, 1);
    expect(s.p[0].dash).toBeGreaterThan(0);
    expect(s.p[4].stun).toBeGreaterThan(0);
    expect(s.call).toBe('beat');
    expect(s.p[1].rest).toBeGreaterThan(0);
    run(s, 10);
    expect(s.p[0].y).toBeGreaterThan(MID + 50);
    expect(s.tackles).toBe(0);
  });

  it('wrong-foots a defender drawn in before a pass', () => {
    const s = open();
    s.seats[1].on = 4;
    put(s, 4, 600, MID);
    pass(s, 0, 1);
    expect(s.ball.recv).toBe(1);
    expect(s.p[4].stun).toBeGreaterThan(0);
  });

  it('lunges into a tackle on defense', () => {
    const s = open();
    s.seats[1].on = 4;
    put(s, 4, 620, MID);
    s.p[4].cool = 0;
    run(s, 14, null, toPad({ taps: 1 }));
    expect(s.tackles).toBe(1);
  });

  it('scores a try and gives the other side the ball', () => {
    const s = open();
    put(s, 0, TRY - 10, MID);
    run(s, 10, toPad({ x: 1 }));
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('try');
    until(s, () => s.phase === 'ready');
    expect(sport.sideOf(s.ball.has)).toBe(1);
    expect(s.kit.hold?.left).toBe(sport.holdClock?.full);
  });

  it('dives over the line', () => {
    const s = open();
    put(s, 0, TRY - 80, MID);
    expect(action(s, 0)).toBe('Dive');
    press(s);
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('dive');
  });

  it('switches on defense only when asked', () => {
    const s = open();
    const t = s.seats[1];
    t.on = 4;
    put(s, 4, 1000, 60);
    put(s, 5, 700, MID);
    put(s, 6, 1000, H - 60);
    put(s, 7, 1000, 200);
    run(s, 20);
    expect(t.on).toBe(4);
    const swap = (i?: number) => run(s, 1, null, toPad({ swapTaps: t.swaps + 1, pick: i }));
    swap();
    expect(t.on).toBe(5);
    swap(7);
    expect(t.on).toBe(7);
  });

  it('ends on the winning try and goes to overtime when level', async () => {
    const t = open();
    t.clock = 1;
    run(t, 3);
    expect(t.extra).toBe(true);
    const s = open();
    s.scores = [2, 0];
    put(s, 0, TRY + 5, MID);
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 5 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('shares a side', () => {
    const s = open(6);
    const mate = s.seats[2].on;
    put(s, mate, 450, 480);
    step(s, [null, null, toPad({ altTaps: 1 })], random);
    expect(s.seats[2].ask).toBeGreaterThan(0);
    step(s, [choose(s, 0, 'medium')], random);
    expect(s.ball.recv).toBe(mate);
    until(s, () => s.ball.has === mate);
    // Turnovers go round the seats of a side.
    const got = new Set<number>();
    for (let k = 0; k < 3; k++) {
      s.set = 0;
      s.roll = false;
      s.kit.hold!.left = 1;
      run(s, 1);
      got.add(s.ball.has);
      s.set = 0;
      s.kit.hold!.left = 1;
      run(s, 1);
    }
    expect(got.size).toBe(3);
  });

  it('keeps each person on one player with a fixed squad', async () => {
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    const s = m.state as State;
    expect(fixedSquad(s)).toBe(true);
    expect(s.p.length).toBe(s.seats.length);
    const on = s.seats[0].on;
    const inputs: Json[][] = Array.from({ length: 90 }, () => []);
    inputs[50][0] = toPad({ altTaps: 1 });
    await m.advance(inputs);
    expect(m.state.seats[0].on).toBe(on);
    expect(m.state.ball.has).not.toBe(on);
  });
});
