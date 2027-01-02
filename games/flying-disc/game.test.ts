import { describe, expect, it } from 'vitest';
import { fixedSquad, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { along, discAt, flightTime, plan, tail } from './flight';
import { game } from './game';
import {
  action,
  aimOf,
  flying,
  inRange,
  MID,
  RANGE,
  type State,
  second,
  sport,
  start,
  step,
  toss,
  W,
  ZONE,
} from './play';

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
const until = (s: State, done: () => boolean, most = 200) => {
  for (let i = 0; i < most && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const press = (s: State) => run(s, 1, toPad({ taps: s.seats[0].taps + 1 }));
const put = (s: State, i: number, x: number, y: number) => {
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
};

/** Seat 0 holds the disc at `x`, a teammate waits ahead, and the defense stands aside. */
function open(x = 300) {
  const s = start(3, random);
  sport.clock.ready(s, 0);
  put(s, 0, x, MID);
  put(s, 1, x + 200, MID - 60);
  put(s, 2, x - 100, 80);
  for (let i = 3; i < 6; i++) {
    put(s, i, 60 + i * 50, 540);
    sport.stun(s.p[i], 5);
  }
  run(s, 1);
  return s;
}

describe('flying disc', () => {
  it('curves and slows as it flies', () => {
    const f = plan({ x: 100, y: 300 }, { x: 400, y: 300 }, 80);
    expect(along(f, 0.5).y).toBeGreaterThan(360);
    expect(discAt(f, f[5]).x).toBeCloseTo(400);
    const early = discAt(f, 5).x - discAt(f, 0).x;
    const late = discAt(f, f[5]).x - discAt(f, f[5] - 5).x;
    expect(early).toBeGreaterThan(late);
    expect(discAt(f, f[5] + tail(f)).z).toBeCloseTo(0);
    expect(flightTime(300, true)).toBeGreaterThan(flightTime(300, false));
    expect(inRange({ x: 100, y: 300 }, 900, 300).x).toBeCloseTo(100 + RANGE);
  });

  it('plants the holder and steers the mark', () => {
    const s = open();
    const y = aimOf(s).y;
    run(s, 20, toPad({ y: 1 }));
    expect(s.p[0].x).toBe(300);
    expect(s.p[0].y).toBe(MID);
    expect(s.free).toBe(1);
    expect(aimOf(s).y).toBeGreaterThan(y + 60);
  });

  it('throws to a teammate and follows the disc', () => {
    const s = open();
    expect(action(s, 0)).toBe('Throw');
    expect(second(s, 0)).toBe('Curve');
    run(s, 1, toPad({ swapTaps: 1, pick: 1 }));
    expect(flying(s)).toBe(true);
    expect(s.seats[0].on).toBe(1);
    expect(action(s, 0)).toBe('Dive');
    until(s, () => s.ball.has >= 0);
    expect(s.ball.has).toBe(1);
    expect(s.scores).toEqual([0, 0]);
  });

  it('curves with the second button', () => {
    const s = open();
    run(s, 1, toPad({ altTaps: 1 }));
    expect(s.air[4]).not.toBe(0);
    until(s, () => s.ball.has >= 0);
    expect(sport.sideOf(s.ball.has)).toBe(0);
  });

  it('scores on a catch in the end zone', () => {
    const s = open(W - ZONE - 150);
    toss(s, { x: W - ZONE + 50, y: MID - 60 }, 1, false, random);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    until(s, () => s.phase === 'ready');
    expect(sport.sideOf(s.ball.has)).toBe(1);
  });

  it('turns over when held too long', () => {
    const s = open();
    s.stall = 3;
    run(s, 4);
    expect(s.call).toBe('stall');
    expect(s.ball.side).toBe(1);
    until(s, () => s.ball.has >= 0);
    expect(s.seats[1].on).toBe(s.ball.has);
    expect(s.seats[0].on).toBe(0);
  });

  it('lets a diving defender knock it down', () => {
    const s = open();
    toss(s, { x: 520, y: MID }, 1, false, random);
    put(s, 1, 700, 100);
    const d = s.seats[1].on;
    sport.stun(s.p[d], 0);
    put(s, d, 520, MID + 90);
    until(s, () => s.ball.age >= s.air[5] - 10);
    expect(action(s, 1)).toBe('Dive');
    run(s, 1, null, toPad({ taps: 1 }));
    expect(s.dive[d]).toBeGreaterThan(0);
    until(s, () => !flying(s));
    expect(s.call).toBe('block');
    expect(s.up).toBe(d);
  });

  it('switches on defense only when asked', () => {
    const s = open();
    const was = s.seats[1].on;
    expect(second(s, 1)).toBe('Switch');
    toss(s, { x: 500, y: MID - 60 }, 1, false, random);
    run(s, 10);
    expect(s.seats[1].on).toBe(was);
    run(s, 1, null, toPad({ swapTaps: 1 }));
    expect(s.seats[1].on).not.toBe(was);
  });

  it('keeps one player with permanent teammates', async () => {
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    expect(fixedSquad(m.state)).toBe(true);
    expect(m.state.seats).toHaveLength(6);
    const s = m.state as State;
    sport.clock.ready(s, 0);
    const on = s.seats[0].on;
    run(s, 1);
    press(s);
    expect(flying(s)).toBe(true);
    expect(s.seats[0].on).toBe(on);
    expect(action(s, 0)).toBe('Cut');
    expect(second(s, 0)).toBe('Call');
  });
});
