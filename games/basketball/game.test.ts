import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  ARC,
  action,
  CALM,
  contest,
  H,
  isFresh,
  MID,
  PEAK,
  STEADY,
  type State,
  sport,
  start,
  steadiness,
  step,
  windowOf,
} from './play';

const target = sport.court.goal(0).x;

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
const defend = (s: State) => run(s, 1, null, toPad({ taps: s.seats[1].taps + 1 }));
const pass = (s: State, x = 0, y = 0) => run(s, 1, toPad({ x, y, altTaps: s.seats[0].alts + 1 }));
/** Holds the shot button until the meter reaches `n`. */
const hold = (s: State, n: number) => {
  const taps = s.seats[0].taps + 1;
  run(s, n - 1, toPad({ held: true, taps }));
  run(s, 1, toPad({ taps }));
};
const put = (s: State, i: number, x: number, y: number) => {
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
};
const guard = (s: State, x: number, y: number) => {
  put(s, 3, x, y);
  s.p[3].cool = 0;
  s.seats[1].on = 3;
  s.seats[1].lock = 999;
};

/** Seat 0 has the ball `far` from the hoop and the defenders stand aside. */
function open(far = 180) {
  const s = start(11, random);
  until(s, () => s.phase === 'play');
  for (let i = 3; i < 6; i++) {
    put(s, i, 100 + i * 60, H - 40);
    s.p[i].cool = 999;
  }
  s.seats[1].lock = 999;
  put(s, 0, target - far, MID);
  put(s, 1, target - 180, 100);
  put(s, 2, target - 180, 460);
  run(s, 1);
  return s;
}

describe('basketball', () => {
  it('dribbles where the controls push', async () => {
    const m = await play(game);
    const on = m.state.seats[0].on;
    const y = m.state.p[on].y;
    const inputs: Json[][] = Array.from({ length: 90 }, () => []);
    inputs[0][0] = toPad({ y: 1 });
    await m.advance(inputs);
    expect(m.state.p[on].y).toBeGreaterThan(y + 50);
  });

  it('rewards a well timed release and hands the ball over', () => {
    const s = open();
    hold(s, PEAK);
    expect(s.ball.flight).toBe('shot');
    expect(s.rel).toBe(0);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([2, 0]);
    until(s, () => s.phase === 'ready');
    expect(sport.sideOf(s.ball.has)).toBe(1);
  });

  it('misses an early or late release and plays the rebound', () => {
    const s = open();
    hold(s, PEAK - 12);
    expect(s.rel).toBe(-1);
    until(s, () => s.ball.flight === 'board');
    expect(s.scores).toEqual([0, 0]);
    const on = s.seats[0].on;
    put(s, on, s.land.x, s.land.y);
    until(s, () => s.ball.has >= 0);
    expect(sport.sideOf(s.ball.has)).toBe(0);
    expect(s.seats[0].on).toBe(s.ball.has);

    const t = open();
    hold(t, PEAK + 12);
    expect(t.rel).toBe(1);
  });

  it('shoots on a second tap', () => {
    const s = open();
    press(s);
    run(s, PEAK - 2);
    expect(s.rise).toBe(PEAK - 1);
    press(s);
    expect(s.ball.flight).toBe('shot');
    expect(s.rel).toBe(0);
  });

  it('counts three from beyond the arc', () => {
    const s = open(ARC + 20);
    hold(s, PEAK);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([3, 0]);
  });

  it('dunks near the hoop with one press', () => {
    const s = open(70);
    expect(action(s, 0)).toBe('Finish');
    press(s);
    expect(s.ball.flight).toBe('dunk');
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('dunk');
  });

  it('passes to the chosen teammate for a catch-and-shoot', () => {
    const s = open();
    const plain = windowOf(s);
    pass(s, 0, 1);
    expect(s.ball.flight).toBe('pass');
    expect(s.ball.recv).toBe(2);
    expect(s.seats[0].on).toBe(2);
    until(s, () => s.ball.has === 2);
    expect(isFresh(s)).toBe(true);
    put(s, 2, target - 180, MID);
    expect(windowOf(s)).toBeGreaterThan(plain);
  });

  it('throws an alley-oop to a teammate near the hoop', () => {
    const s = open(260);
    put(s, 1, target - 60, MID - 30);
    run(s, 1, toPad({ x: s.p[1].x, y: s.p[1].y, pointing: true, altTaps: 1 }));
    expect(s.ball.recv).toBe(1);
    press(s);
    until(s, () => s.ball.flight === 'dunk');
    until(s, () => s.phase === 'pause');
    expect(s.call).toBe('oop');
  });

  it('lets a defender cut off a pass', () => {
    const s = open();
    put(s, 1, s.p[0].x, 60);
    guard(s, s.p[0].x, 170);
    run(s, 1, toPad({ x: s.p[1].x, y: 60, pointing: true, altTaps: 1 }));
    until(s, () => s.ball.has >= 0);
    expect(s.ball.has).toBe(3);
  });

  it('narrows the window against a defender', () => {
    const s = open();
    const plain = windowOf(s);
    guard(s, s.p[0].x + 50, MID);
    expect(contest(s, 0)).toBeGreaterThan(0.8);
    expect(windowOf(s)).toBeLessThan(plain);
  });

  it('widens the window near the hoop and narrows it farther out', () => {
    const at = (far: number, steady = 0) => windowOf(open(far), steady);
    expect(at(120)).toBeGreaterThan(at(180) + 0.8);
    expect(at(180)).toBeGreaterThan(at(ARC + 20) + 1);
    expect(at(ARC + 20)).toBeGreaterThan(at(400));
    // Distance matters more than standing still.
    expect(at(120)).toBeGreaterThan(at(ARC + 20, 1));
    // Even a long shot keeps a window worth aiming for.
    const s = open(450);
    const taps = s.seats[0].taps + 1;
    for (let i = 1; i < PEAK; i++) step(s, [toPad({ held: true, taps })], fixed(0.1));
    step(s, [toPad({ taps })], fixed(0.1));
    expect(s.win).toBeGreaterThanOrEqual(2);
    expect(s.rel).toBe(0);
    expect(s.good).toBe(true);
  });

  it('steadies a shot while standing still and starts over on moving', () => {
    const s = open(220);
    s.still = 0;
    const wait = (n: number) => {
      run(s, n);
      for (let i = 3; i < 6; i++) put(s, i, 100 + i * 60, H - 40);
    };
    const plain = windowOf(s);
    wait(STEADY / 2);
    const half = windowOf(s);
    expect(half - plain).toBeGreaterThan(windowOf(s, 1) - half);
    wait(STEADY / 2);
    const full = windowOf(s);
    expect(full).toBeGreaterThan(half);
    expect((full * 2 + 1) / (plain * 2 + 1)).toBeCloseTo(1 + CALM, 1);
    wait(STEADY);
    expect(steadiness(s)).toBe(1);
    expect(windowOf(s)).toBe(full);

    run(s, 1, toPad({ y: 1 }));
    expect(s.still).toBe(0);
    put(s, 0, target - 220, MID);
    expect(windowOf(s)).toBe(plain);

    // Holding the shot adds nothing.
    hold(s, PEAK + Math.floor(full));
    expect(s.win).toBe(plain);
    expect(s.rel).toBe(1);

    const t = open(220);
    t.still = STEADY;
    hold(t, PEAK + Math.floor(full));
    expect(t.win).toBe(full);
    expect(t.rel).toBe(0);
    expect(t.still).toBe(0);
  });

  it('gives an open shooter most of the bonus with defenders closing in', () => {
    const s = start(11, random);
    until(s, () => s.phase === 'play');
    const tick = (input: unknown = null) => step(s, [input, choose(s, 1, 'medium')], random);
    // Catch a pass on the wing while the defense recovers.
    put(s, 0, target - 330, MID);
    put(s, 1, target - 180, MID - 180);
    put(s, 2, target - 180, MID + 180);
    put(s, 3, target - 270, MID);
    put(s, 4, target - 90, MID - 70);
    put(s, 5, target - 110, MID + 90);
    tick(toPad({ swapTaps: 1, pick: 1 }));
    for (let i = 0; i < 60 && s.ball.has !== 1; i++) tick();
    expect(s.ball.has).toBe(1);
    expect(contest(s, 1)).toBeLessThan(0.2);
    for (let i = 0; i < STEADY / 2; i++) tick();
    expect(steadiness(s)).toBeGreaterThanOrEqual(0.75);
    tick(toPad({ held: true, taps: 1 }));
    const first = s.win;
    for (let i = 1; i < PEAK - 1; i++) tick(toPad({ held: true, taps: 1 }));
    expect(s.win).toBe(first);
    tick(toPad({ taps: 1 }));
    expect(s.ball.flight).toBe('shot');
    expect(s.rel).toBe(0);
  });

  it('steals from a careless dribbler', () => {
    const s = open(300);
    guard(s, s.p[0].x + 50, MID);
    s.ball.safe = 0;
    expect(action(s, 1)).toBe('Steal');
    step(s, [null, toPad({ taps: 1 })], fixed(0.2));
    expect(s.ball.has).toBe(3);
    expect(s.call).toBe('steal');
  });

  it('blocks a shot with a jump', () => {
    const s = open(80);
    guard(s, s.p[0].x + 45, MID);
    expect(action(s, 1)).toBe('Block');
    defend(s);
    run(s, 4);
    press(s);
    until(s, () => s.call === 'block');
    expect(s.ball.side).toBe(1);
  });

  it('crosses over on a sharp cut', () => {
    const s = open(400);
    for (let i = 0; i < 30; i++) {
      guard(s, s.p[0].x + 70, s.p[0].y);
      run(s, 1, toPad({ y: -1 }));
    }
    step(s, [toPad({ y: 1 }), null], fixed(0.01));
    expect(s.p[0].dash).toBeGreaterThan(0);
    expect(s.p[3].stun).toBeGreaterThan(0);
  });

  it('switches players on defense', () => {
    const s = open();
    const was = s.seats[1].on;
    run(s, 1, null, toPad({ swapTaps: 1 }));
    expect(s.seats[1].on).not.toBe(was);
    expect(sport.sideOf(s.seats[1].on)).toBe(1);
    run(s, 1, null, toPad({ swapTaps: 2, pick: was }));
    expect(s.seats[1].on).toBe(was);
  });

  it('keeps the same player without the ball until switched', () => {
    const s = open(300);
    const was = s.seats[1].on;
    const other = was === 3 ? 4 : 3;
    for (let i = 3; i < 6; i++) put(s, i, 100, 60 + i * 60);
    put(s, other, s.p[0].x + 80, MID);
    s.seats[1].lock = 0;
    run(s, 90);
    expect(s.seats[1].on).toBe(was);

    const shooter = s.seats[0].on;
    hold(s, PEAK - 14);
    until(s, () => s.ball.flight === 'board');
    expect(s.seats[0].on).toBe(shooter);
    expect(s.seats[1].on).toBe(was);
  });

  it('passes to a teammate picked by hand', () => {
    const s = open();
    run(s, 1, toPad({ swapTaps: 1 }));
    expect(s.ball.has).toBe(0);
    run(s, 1, toPad({ swapTaps: 2, pick: 2 }));
    expect(s.ball.recv).toBe(2);
  });

  it('turns the ball over when the shot clock runs out', () => {
    const s = open();
    s.shot = 2;
    run(s, 3);
    expect(sport.sideOf(s.ball.has)).toBe(1);
    expect(s.call).toBe('clock');
  });

  it('ends on the winning basket', async () => {
    const s = open(70);
    s.scores = [10, 0];
    press(s);
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 40 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('goes to overtime when tied and ends when someone leads', () => {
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

  it('seats several players on each team', async () => {
    const s = start(7, random, 6);
    until(s, () => s.phase === 'play');
    expect(sport.crowded(s, 0)).toBe(true);
    expect(s.ball.has).toBe(s.seats[0].on);
    expect(action(s, 2)).toBe('Cut');
    // Calling for the ball gets a pass from a computer teammate.
    step(s, [null, null, toPad({ altTaps: 1 })], random);
    expect(s.seats[2].ask).toBeGreaterThan(0);
    for (let i = 0; i < 60 && s.ball.has === 0; i++) step(s, [choose(s, 0, 'medium')], random);
    expect(s.ball.recv).toBe(s.seats[2].on);
    until(s, () => s.ball.has === s.seats[2].on);
    expect(s.seats[0].on).toBe(0);
    // Tapping a teammate someone else steers passes to them.
    const inputs: unknown[] = [];
    inputs[2] = toPad({ swapTaps: 1, pick: s.seats[4].on });
    step(s, inputs, random);
    expect(s.ball.recv).toBe(s.seats[4].on);
    expect(s.seats[2].on).toBe(1);
    // With nobody to switch to, the second button dashes.
    step(s, [null, toPad({ x: -1, altTaps: 1 })], random);
    expect(s.p[s.seats[1].on].dash).toBeGreaterThan(0);
    expect(JSON.stringify(s).length).toBeLessThan(3000);

    // Teammates take turns bringing the ball in.
    until(s, () => s.ball.has === s.seats[4].on);
    put(s, s.seats[4].on, target - 60, MID);
    for (let i = 3; i < 6; i++) put(s, i, 100, 60 + i * 60);
    const shot: unknown[] = [];
    shot[4] = toPad({ taps: 1 });
    step(s, shot, random);
    until(s, () => s.phase === 'ready');
    expect(s.ball.has).toBe(s.seats[1].on);

    until(s, () => s.phase === 'play');
    s.scores = [0, 6];
    put(s, s.seats[1].on, sport.court.goal(1).x + 60, MID);
    for (let i = 0; i < 3; i++) put(s, i, 800, 100 + i * 100);
    step(s, [null, toPad({ taps: 1 })], random);
    const m = await play<typeof game>({ ...game, setup: () => s }, { seats: 6 });
    await m.advance(Array.from({ length: 40 }, () => []));
    expect(m.result?.winners).toEqual([1, 3, 5]);
  });

  it('keeps one player beside permanent teammates', () => {
    const squad = {
      control: 'fixed' as const,
      bots: [null, 'medium' as const],
      strength: 'medium' as const,
    };
    const s = start(11, random, 2, squad);
    until(s, () => s.phase === 'play');
    expect(s.seats).toHaveLength(6);
    pass(s);
    expect(s.ball.flight).toBe('pass');
    expect(s.seats[0].on).toBe(0);
    until(s, () => s.ball.has > 0);
    expect(action(s, 0)).toBe('Cut');
    // The person brings the ball in each time.
    for (let i = 0; i < 2; i++) {
      s.shot = 1;
      run(s, 2);
      until(s, () => s.phase === 'play');
    }
    expect(s.ball.has).toBe(0);
    expect(JSON.stringify(s).length).toBeLessThan(3000);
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

  it('lets the passer call an alley-oop for a friend', () => {
    const s = start(7, random, 4);
    until(s, () => s.phase === 'play');
    for (let i = 3; i < 6; i++) {
      put(s, i, 100, 60 + i * 60);
      s.p[i].cool = 999;
    }
    const mate = s.seats[2].on;
    put(s, 0, target - 260, MID);
    put(s, mate, target - 60, MID - 30);
    step(s, [toPad({ swapTaps: 1, pick: mate })], random);
    expect(s.ball.recv).toBe(mate);
    expect(action(s, 0)).toBe('Shoot');
    press(s);
    until(s, () => s.ball.flight === 'dunk');
    expect(s.kind).toBe('oop');
  });
});
