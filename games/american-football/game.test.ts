import { describe, expect, it } from 'vitest';
import type { Random } from 'zolvery';
import { play } from 'zolvery/test';
import {
  ALL,
  CMD,
  canKick,
  drivesLeft,
  EXTRA,
  type Input,
  input,
  KICK_FROM,
  MOST_PLAYS,
  RB,
  SIDE,
  START,
  type State,
  start,
  step,
} from './field';
import { game } from './game';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
const say = (s: State, seat: number, cmd: number, level = 0, quick = 0) => {
  const inputs: (Input | null)[] = [null, null];
  inputs[seat] = input({}, cmd, s.counts[seat] + 1, level, quick);
  step(s, inputs, random);
};
const until = (s: State, done: () => boolean, inputs: unknown[] = []) => {
  for (let i = 0; i < 900 && !done(); i++) step(s, inputs, random);
  expect(done()).toBe(true);
};
const snap = (s: State, slot = 0) => {
  say(s, s.poss, CMD.pick + slot);
  until(s, () => s.phase === 'live');
};
/** Ends a run with the carrier tackled at `x`. */
const tackledAt = (s: State, x: number) => {
  snap(s);
  s.ran = 60;
  s.x[RB] = x - 0.6;
  s.y[RB] = 18;
  s.x[SIDE] = x + 0.5;
  s.y[SIDE] = 18;
  s.held = s.held.map(() => 0);
  s.mark = s.mark.map(() => -2);
  until(s, () => s.phase === 'dead');
};
const next = (s: State) => until(s, () => s.phase !== 'dead' || s.over);

describe('american football', () => {
  it('gives a first down after ten yards', () => {
    const s = start(2, random);
    tackledAt(s, START + 4);
    expect([s.down, s.los, s.left]).toEqual([2, START + 4, MOST_PLAYS - 1]);
    next(s);
    tackledAt(s, START + 11);
    expect(s.call).toBe('first');
    expect([s.down, s.first]).toEqual([1, START + 21]);
  });

  it('turns the ball over after four downs', () => {
    const s = start(2, random);
    s.down = 4;
    tackledAt(s, START + 2);
    expect(s.call).toBe('downs');
    next(s);
    expect(s.poss).toBe(1);
    expect(s.los).toBe(START);
    expect(drivesLeft(s, 0)).toBe(1);
  });

  it('steers the runner', () => {
    const run = (y: number) => {
      const s = start(2, random);
      snap(s);
      for (let d = SIDE; d < ALL; d++) s.held[d] = 200;
      for (let i = 0; i < 60; i++) step(s, [input({ y })], random);
      return s.y[RB];
    };
    expect(run(1)).toBeGreaterThan(run(-1) + 10);
  });

  it('completes a pass to an open receiver', () => {
    const s = start(2, random);
    snap(s, 1);
    say(s, 0, CMD.pass + 2);
    expect(s.ball).toBe(1);
    for (let d = SIDE; d < ALL; d++) {
      s.x[d] = s.los + 40;
      s.held[d] = 200;
    }
    until(s, () => s.ball !== 1);
    expect(s.carrier).toBe(2);
    say(s, 0, CMD.juke);
    expect(s.juke).toBeGreaterThan(0);
  });

  it('sacks a quarterback who holds the ball', () => {
    const s = start(2, random);
    snap(s, 2);
    until(s, () => s.phase === 'dead');
    expect(s.call).toBe('sack');
    expect(s.gain).toBeLessThan(0);
  });

  it('offers a field goal on fourth down in range', () => {
    const s = start(2, random);
    s.los = KICK_FROM + 20;
    s.first = s.los + 10;
    expect(canKick(s)).toBe(false);
    say(s, 0, CMD.kick);
    expect(s.phase).toBe('pick');
    s.down = 4;
    say(s, 0, CMD.kick);
    until(s, () => s.phase === 'dead');
    expect(s.scores).toEqual([3, 0]);
  });

  it('ends early when the lead is safe', async () => {
    const s = start(1, random);
    s.scores = [14, 0];
    tackledAt(s, 101);
    expect(s.scores).toEqual([21, 0]);
    const m = await play<typeof game>({ ...game, setup: () => s });
    await m.advance(Array.from({ length: 90 }, () => []));
    expect(m.result?.winners).toEqual([0]);
  });

  it('plays overtime after a tie', () => {
    const s = start(1, random);
    s.drive = 2;
    s.poss = 1;
    s.down = 4;
    tackledAt(s, START);
    next(s);
    expect([s.over, s.poss, s.los]).toEqual([false, 0, EXTRA]);
  });

  it('plays a computer drive in brief', () => {
    const s = start(2, random);
    s.down = 4;
    tackledAt(s, START);
    const inputs = [input({}, 0, s.counts[0], 0, 1), input({}, 0, 0, 2)];
    until(s, () => s.phase === 'plan', inputs);
    inputs[0] = input({}, CMD.plan + 1, s.counts[0] + 1, 0, 1);
    step(s, inputs, random);
    expect(s.phase).toBe('quick');
    until(s, () => s.phase === 'dead', inputs);
    expect(s.ended).toBe(1);
  });

  it('plays out between computers', async () => {
    const m = await play(game, { seats: ['hard', 'easy'], settings: { drives: '1' } });
    await m.autoplay();
    expect(m.state.over).toBe(true);
  });
});
