import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import { at, H, LINE, MID, MOUTH, type State, sport, start, step, target, teamOf } from './rink';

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
const shoot = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, taps: s.seats[0].taps + 1 }));
const pass = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, altTaps: s.seats[0].alts + 1 }));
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
    const on = m.state.seats[0].on;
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
    expect(s.ball.flight).toBe('pass');
    expect(s.ball.recv).toBe(2);
    expect(s.seats[0].on).toBe(2);
    until(s, () => s.ball.has === 2);
    expect(sport.quick(s)).toBe(true);
    shoot(s);
    expect(s.ball.flight).toBe('quick');
  });

  it('takes a one-timer asked for during the pass', () => {
    const s = open();
    pass(s);
    shoot(s);
    until(s, () => s.ball.flight === 'quick');
  });

  it('lets a defender cut off a pass', () => {
    const s = open();
    put(s, 1, 650, 80);
    put(s, 3, 650, 180);
    s.p[3].cool = 0;
    s.seats[1].on = 3;
    run(s, 1, toPad({ x: 650, y: 80, pointing: true, altTaps: 1 }));
    until(s, () => s.ball.has >= 0);
    expect(s.ball.has).toBe(3);
  });

  it('scores in the open corner and hands the puck over', () => {
    const s = open();
    s.k[1].y = MID - 40;
    run(s, 1, toPad({ x: target(0), y: MID + 50, pointing: true, taps: 1 }));
    expect(s.aim[0]).toBeGreaterThan(MID);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    until(s, () => s.phase === 'ready');
    expect(teamOf(s.ball.has)).toBe(1);
  });

  it('saves a shot straight at the goalie', () => {
    const s = open();
    s.ball.has = -1;
    s.ball.flight = 'shot';
    s.ball.age = 0;
    Object.assign(s.ball, { x: target(0) - 200, y: MID, vx: 900, vy: 0 });
    until(s, () => s.ball.flight !== 'shot');
    expect(s.scores).toEqual([0, 0]);
    expect(s.ball.side).toBe(1);
  });

  it('keeps a wide shot in play', () => {
    const s = open();
    s.ball.has = -1;
    s.ball.flight = 'shot';
    Object.assign(s.ball, { x: target(0) - 150, y: MID - MOUTH - 60, vx: 900, vy: 0 });
    run(s, 30);
    expect(s.scores).toEqual([0, 0]);
    expect(s.ball.vx).toBeLessThan(0);
  });

  it('wins the puck with a check', () => {
    const s = open();
    put(s, 3, 740, MID);
    s.p[3].cool = 0;
    s.seats[1].on = 3;
    s.ball.safe = 0;
    for (let i = 0; i < 12; i++) step(s, [null, toPad({ x: -1, taps: 1 })], random);
    expect(s.ball.has).toBe(3);
  });

  it('switches to the skater nearest the puck, then round the team', () => {
    const s = open();
    const t = s.seats[1];
    t.on = 3;
    put(s, 3, 200, 100);
    put(s, 4, 300, 400);
    put(s, 5, 800, MID);
    run(s, 120);
    expect(t.on).toBe(3);
    const swap = (pick?: number) =>
      step(s, [null, toPad({ swapTaps: s.seats[1].swaps + 1, pick })], random);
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
    expect(s.ball.has).toBe(0);
    run(s, 1, toPad({ swapTaps: 2, pick: 2 }));
    expect(s.ball.recv).toBe(2);
  });

  it('ends on the winning goal', async () => {
    const s = open();
    s.scores = [2, 0];
    s.ball.has = -1;
    s.k[1] = { x: at(1, LINE + 30), y: MID - 50, lag: 99 };
    s.ball.flight = 'shot';
    Object.assign(s.ball, { x: target(0) - 100, y: MID + 40, vx: 900, vy: 0 });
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

  it('seats several players on each team', async () => {
    const s = start(3, random, 6);
    until(s, () => s.phase === 'play');
    expect(sport.crowded(s, 0)).toBe(true);
    expect(s.ball.has).toBe(s.seats[0].on);
    // Calling for the puck gets a pass from a computer teammate.
    step(s, [null, null, toPad({ altTaps: 1 })], random);
    expect(s.seats[2].ask).toBeGreaterThan(0);
    for (let i = 0; i < 60 && s.ball.has === 0; i++) step(s, [choose(s, 0, 'medium')], random);
    expect(s.ball.recv).toBe(s.seats[2].on);
    until(s, () => s.ball.has === s.seats[2].on);
    // Tapping a teammate someone else steers passes to them.
    const inputs: unknown[] = [];
    inputs[2] = toPad({ swapTaps: 1, pick: s.seats[4].on });
    step(s, inputs, random);
    expect(s.ball.recv).toBe(s.seats[4].on);
    expect(s.seats[2].on).toBe(1);
    // The next faceoff goes to another teammate.
    s.scores = [0, 1];
    sport.restart(s, 0, random);
    expect(s.ball.has).toBe(s.seats[2].on);
    expect(JSON.stringify(s).length).toBeLessThan(3000);

    s.scores = [2, 0];
    s.phase = 'play';
    s.ball.has = -1;
    s.k[1] = { x: at(1, LINE + 30), y: MID - 50, lag: 99 };
    s.ball.flight = 'shot';
    Object.assign(s.ball, { x: target(0) - 100, y: MID + 40, vx: 900, vy: 0 });
    const m = await play<typeof game>({ ...game, setup: () => s }, { seats: 6 });
    await m.advance(Array.from({ length: 20 }, () => []));
    expect(m.result?.winners).toEqual([0, 2, 4]);
  });

  it('keeps one skater beside permanent teammates', async () => {
    const squad = {
      control: 'fixed' as const,
      bots: [null, 'medium' as const],
      strength: 'medium' as const,
    };
    const s = start(3, random, 2, squad);
    until(s, () => s.phase === 'play');
    expect(s.seats).toHaveLength(6);
    expect(s.ball.has).toBe(0);
    pass(s);
    expect(s.ball.flight).toBe('pass');
    expect(s.seats[0].on).toBe(0);
    run(s, 60);
    run(s, 1, toPad({ swapTaps: 1 }));
    expect(s.seats[0].on).toBe(0);
    expect(JSON.stringify(s).length).toBeLessThan(3000);

    const m = await play(game, {
      seats: ['hard', 'easy'],
      settings: { goal: '3', squad: 'fixed' },
    });
    await m.autoplay();
    expect(m.state.over).toBe(true);
    expect(m.result!.winners.every((w) => w < 2)).toBe(true);
  });

  it('switches into a computer seat beside a person', async () => {
    const m = await play(game, { seats: [null, 'medium', 'medium', 'medium'] });
    expect(m.state.squad?.spare).toEqual([2]);
    const s = JSON.parse(JSON.stringify(m.state)) as State;
    until(s, () => s.phase === 'play');
    const mate = s.seats[2].on;
    step(s, [toPad({ swapTaps: 1, pick: mate })], random);
    expect(s.ball.recv).toBe(mate);
    expect(s.seats[0].on).toBe(mate);
  });

  it('plays out with two to a team', async () => {
    const m = await play(game, {
      seats: ['hard', 'easy', 'hard', 'easy'],
      settings: { goal: '3' },
    });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0, 2]);
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { goal: '3' } });
    await m.autoplay();
    expect(m.result?.winners).toEqual([0]);
  });
});
