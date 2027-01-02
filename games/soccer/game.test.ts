import { describe, expect, it } from 'vitest';
import { holdPad, type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import { ATTACK, CLOSE, H, LINE, MID, type State, sport, start, step, W } from './pitch';

const target = W - LINE;
const PEAK = sport.meter!.peak;

const fixed = (v: number): Random => ({
  next: () => v,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
});
const random = fixed(0.5);
const run = (s: State, n: number, input: unknown = null, other: unknown = null) => {
  for (let i = 0; i < n; i++) step(s, [input, other], random);
};
const until = (s: State, done: () => boolean) => {
  for (let i = 0; i < 300 && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const press = (s: State) => run(s, 1, toPad({ taps: s.seats[0].taps + 1 }));
const passTo = (s: State, i: number) => run(s, 1, toPad({ swapTaps: 1, pick: i }));
const hold = (s: State, n: number) => {
  const taps = s.seats[0].taps + 1;
  run(s, n, toPad({ held: true, taps }));
  run(s, 1, toPad({ taps }));
};
const put = (s: State, i: number, x: number, y: number) => {
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
};

/** Seat 0 has the ball `far` from goal and the defenders stand aside. */
function open(far = 220) {
  const s = start(5, random);
  until(s, () => s.phase === 'play');
  for (let i = 3; i < 6; i++) {
    put(s, i, 100 + i * 60, H - 40);
    s.p[i].cool = 999;
  }
  s.seats[1].lock = 999;
  put(s, 0, target - far, MID);
  put(s, 1, target - 180, 160);
  put(s, 2, target - 180, 440);
  run(s, 1);
  return s;
}

describe('soccer', () => {
  it('dribbles where the controls push', async () => {
    const m = await play(game);
    const on = m.state.seats[0].on;
    const y = m.state.p[on].y;
    const inputs: Json[][] = Array.from({ length: 90 }, () => []);
    inputs[0][0] = toPad({ y: 1 });
    await m.advance(inputs);
    expect(m.state.p[on].y).toBeGreaterThan(y + 50);
  });

  it('scores with a well timed shot and kicks off again', () => {
    const s = open();
    hold(s, PEAK - 1);
    expect(s.ball.flight).toBe('quick');
    expect(sport.meterOf(s, 0)!.rel).toBe(0);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('quick');
    until(s, () => s.phase === 'ready');
    expect(sport.sideOf(s.ball.has)).toBe(1);
  });

  it('marks an early release', () => {
    const s = open();
    hold(s, PEAK - 14);
    expect(s.ball.flight).toBe('shot');
    expect(sport.meterOf(s, 0)!.rel).toBe(-1);
  });

  it('finishes up close with one press', () => {
    const s = open(CLOSE - 30);
    expect(sport.action(s, 0)).toBe('finish');
    press(s);
    expect(s.ball.flight).toBe('shot');
  });

  it('passes along the ground', () => {
    const s = open(400);
    put(s, 2, target - 400, MID + 200);
    passTo(s, 2);
    expect(s.ball.flight).toBe('pass');
    expect(s.ball.span).toBe(0);
    until(s, () => s.ball.has === 2);
    expect(s.seats[0].on).toBe(2);
    expect(sport.quick(s)).toBe(true);
  });

  it('crosses through the air for a volley', () => {
    const s = open(200);
    put(s, 0, target - 150, 80);
    put(s, 1, target - 120, MID + 40);
    run(s, 1);
    passTo(s, 1);
    expect(s.ball.span).toBeGreaterThan(0);
    press(s);
    until(s, () => s.ball.flight === 'volley');
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('volley');
  });

  it('lets the keeper parry a shot into a rebound', () => {
    const s = open(260);
    sport.strike(s, random, { quality: 0.1, quick: false, y: s.kit.k![1].y, z: 10 });
    until(s, () => s.ball.flight === 'rebound');
    expect(s.call).toBe('save');
    expect(sport.landing(s.ball)).not.toBeNull();
    expect(s.scores).toEqual([0, 0]);
  });

  it('keeps the ball inside the end walls', () => {
    const s = open(300);
    put(s, 0, target - 100, 80);
    run(s, 1);
    sport.loft(s, W, 80, { speed: 900, z: 10, flight: 'shot' });
    for (let i = 0; i < 60; i++) {
      run(s, 1);
      expect(s.ball.x).toBeLessThan(target);
    }
  });

  it('tackles a dribbler', () => {
    const s = open(400);
    put(s, 3, s.p[0].x + 45, MID);
    s.p[3].cool = 0;
    s.seats[1].on = 3;
    s.ball.safe = 0;
    expect(sport.action(s, 1)).toBe('tackle');
    step(s, [null, toPad({ taps: 1 })], fixed(0.1));
    expect(s.ball.has).toBe(3);
  });

  it('keeps the same defender until switched', () => {
    const s = open(300);
    const was = s.seats[1].on;
    const other = was === 3 ? 4 : 3;
    put(s, other, s.p[0].x + 80, MID);
    s.seats[1].lock = 0;
    run(s, 60);
    expect(s.seats[1].on).toBe(was);
    run(s, 1, null, toPad({ swapTaps: 1 }));
    expect(s.seats[1].on).not.toBe(was);
  });

  it('turns the ball over when the attack runs out', () => {
    const s = open();
    expect(s.kit.hold!.left).toBeGreaterThan(sport.steps(ATTACK - 1));
    s.kit.hold!.left = 2;
    run(s, 3);
    expect(sport.sideOf(s.ball.has)).toBe(1);
    expect(s.call).toBe('clock');
  });

  it('goes to golden goal when tied', () => {
    const s = open();
    s.clock = 1;
    run(s, 3);
    expect(s.extra).toBe(true);
    expect(s.over).toBe(false);
    const t = open();
    t.scores = [0, 2];
    t.clock = 1;
    run(t, 3);
    expect(t.over).toBe(true);
  });

  it('ends on the winning goal', async () => {
    const s = open();
    s.scores = [4, 0];
    hold(s, PEAK - 1);
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 40 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('seats three players on each team', () => {
    const s = start(5, random, 6);
    until(s, () => s.phase === 'play');
    expect(sport.crowded(s, 0)).toBe(true);
    expect(sport.action(s, 2)).toBe('cut');
    step(s, [null, null, toPad({ altTaps: 1 })], random);
    expect(s.seats[2].ask).toBeGreaterThan(0);
    for (let i = 0; i < 60 && s.ball.has === 0; i++) step(s, [choose(s, 0, 'medium')], random);
    expect(s.ball.recv).toBe(s.seats[2].on);
    until(s, () => s.ball.has === s.seats[2].on);
    expect(s.seats[0].on).toBe(0);
    const inputs: unknown[] = [];
    inputs[2] = holdPad(s.seats[2], true, true);
    step(s, inputs, random);
    expect(sport.meterOf(s, 2)!.rise).toBeGreaterThan(0);
    expect(JSON.stringify(s).length).toBeLessThan(3500);
  });

  it('keeps one player beside permanent teammates', async () => {
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    const s = JSON.parse(JSON.stringify(m.state)) as State;
    until(s, () => s.phase === 'play');
    expect(s.seats).toHaveLength(6);
    const on = s.seats[0].on;
    expect(s.ball.has).toBe(on);
    passTo(s, s.seats[2].on);
    expect(s.ball.flight).toBe('pass');
    run(s, 60);
    run(s, 1, toPad({ swapTaps: 2 }));
    expect(s.seats[0].on).toBe(on);
    expect(JSON.stringify(s).length).toBeLessThan(3500);
  });

  it('switches into a computer seat beside a person', async () => {
    const m = await play(game, { seats: [null, 'medium', 'medium', 'medium'] });
    expect(m.state.squad?.spare).toEqual([2]);
    const s = JSON.parse(JSON.stringify(m.state)) as State;
    until(s, () => s.phase === 'play');
    const mate = s.seats[2].on;
    passTo(s, mate);
    expect(s.ball.recv).toBe(mate);
    expect(s.seats[0].on).toBe(mate);
  });
});
