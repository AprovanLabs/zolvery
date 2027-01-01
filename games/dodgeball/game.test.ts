import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  balls,
  CX,
  FREEZE,
  frozen,
  H,
  HOLD,
  held,
  MID,
  meter,
  nextFor,
  type State,
  sport,
  start,
  step,
  thrown,
  windowOf,
} from './play';

const random: Random = {
  next: () => 0.5,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
};
type Input = Parameters<typeof toPad>[0] & { main?: boolean; alt?: boolean; swap?: boolean };
const pad = (s: State, seat: number, { main, alt, swap, ...o }: Input) => {
  const t = s.seats[seat];
  return toPad({
    ...o,
    taps: t.taps + (main ? 1 : 0),
    altTaps: t.alts + (alt ? 1 : 0),
    swapTaps: t.swaps + (swap ? 1 : 0),
  });
};
const run = (s: State, n: number, seat = 0, o?: Input) => {
  for (let i = 0; i < n; i++) {
    const inputs: unknown[] = [];
    if (o) inputs[seat] = pad(s, seat, o);
    step(s, inputs, random);
  }
};
const until = (s: State, done: () => boolean) => {
  for (let i = 0; i < 400 && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const put = (s: State, i: number, x: number, y: number) =>
  Object.assign(s.p[i], { x, y, vx: 0, vy: 0 });
const give = (s: State, i: number, k = 0) => {
  sport.take(s, i, random, balls(s)[k]);
  return balls(s)[k];
};
const hold = (s: State, n: number) => {
  run(s, 1, 0, { main: true, held: true });
  run(s, n - 2, 0, { held: true });
  run(s, 1, 0, {});
};

/** Every runner has a seat of its own, so only the ones steered move. */
function open(seats = 6) {
  const s = start(10, random, seats);
  until(s, () => s.phase === 'play');
  balls(s).forEach((b, k) => {
    Object.assign(b, { x: k ? 880 : 20, y: 20 + k * 10 });
  });
  [MID, 60, H - 60].forEach((y, k) => {
    put(s, k, 250, y);
    put(s, k + 3, 650, y);
  });
  return s;
}

describe('dodgeball', () => {
  it('moves where the controls push', async () => {
    const m = await play(game);
    const on = m.state.seats[0].on;
    const y = m.state.p[on].y;
    const inputs: Json[][] = Array.from({ length: 80 }, () => []);
    inputs[0][0] = toPad({ y: 1 });
    await m.advance(inputs);
    expect(m.state.p[on].y).toBeGreaterThan(y + 50);
  });

  it('grabs a ball and stays on its own half', () => {
    const s = start(10, random, 6);
    until(s, () => s.phase === 'play');
    run(s, 120, 0, { x: 1 });
    expect(held(s, 0)).toBe(balls(s)[0]);
    expect(s.p[0].x).toBeLessThan(CX);
  });

  it('throws faster from the green zone', () => {
    const s = open();
    const b = give(s, 0);
    hold(s, meter.peak);
    expect(b.flight).toBe('quick');
    expect(b.m.rel).toBe(0);
    const t = open();
    const c = give(t, 0);
    hold(t, meter.peak + 12);
    expect(c.flight).toBe('shot');
    expect(c.m.rel).toBe(1);
    expect(c.vx).toBeLessThan(b.vx);
  });

  it('widens the green zone up close', () => {
    const s = open();
    const b = give(s, 0);
    const far = windowOf(s, 0, 3, b);
    put(s, 0, 380, MID);
    put(s, 3, 520, MID);
    expect(windowOf(s, 0, 3, b)).toBeGreaterThan(far);
  });

  it('always winds up before a throw', () => {
    const s = open();
    const b = give(s, 0);
    run(s, 1, 0, { main: true });
    run(s, 1, 0, { main: true });
    expect(b.has).toBe(0);
    run(s, meter.tap);
    expect(b.has).toBe(0);
    run(s, 1, 0, { main: true });
    expect(thrown(b)).toBe(true);
  });

  it('scores 1 for a hit and freezes the player for five seconds', () => {
    const s = open();
    give(s, 0);
    hold(s, meter.peak);
    until(s, () => s.scores[0] > 0);
    expect(s.scores).toEqual([1, 0]);
    expect(s.phase).toBe('play');
    expect(frozen(s, 3)).toBe(true);
    run(s, 20, 1, { y: 1 });
    expect(s.p[3].y).toBe(MID);
    run(s, FREEZE * 60 - 20);
    expect(frozen(s, 3)).toBe(false);
  });

  it('scores 2 for a catch and frees frozen teammates', () => {
    const s = open();
    sport.freeze(s, 4);
    const b = give(s, 0);
    hold(s, meter.peak);
    until(s, () => b.x > 650 - 120);
    run(s, 1, 1, { main: true });
    until(s, () => b.has === 3);
    expect(s.scores).toEqual([0, 2]);
    expect(frozen(s, 4)).toBe(false);
  });

  it('punishes a catch made too early', () => {
    const s = open();
    const b = give(s, 0);
    run(s, 1, 1, { main: true });
    hold(s, meter.peak);
    until(s, () => !thrown(b));
    expect(s.scores).toEqual([1, 0]);
  });

  it('sidesteps a throw with a dodge', () => {
    const s = open();
    const b = give(s, 0);
    hold(s, meter.peak);
    run(s, 8);
    run(s, 1, 1, { alt: true });
    until(s, () => !thrown(b));
    expect(s.scores).toEqual([0, 0]);
    expect(Math.abs(s.p[3].y - MID)).toBeGreaterThan(60);
  });

  it('throws by itself after five seconds', () => {
    const s = open();
    const b = give(s, 0);
    run(s, HOLD - 30);
    expect(b.has).toBe(0);
    run(s, 32);
    expect(thrown(b)).toBe(true);
  });

  it('keeps control until the player switches', () => {
    const s = open(2);
    give(s, 1);
    sport.freeze(s, 0);
    run(s, 30);
    expect(s.seats[0].on).toBe(0);
    expect(nextFor(s, 0)).toBe(1);
    run(s, 1, 0, { swap: true });
    expect(s.seats[0].on).toBe(1);
    run(s, 1, 0, { swap: true, pick: 2 });
    expect(s.seats[0].on).toBe(2);
  });

  it('ends for the whole team on reaching the target', () => {
    const s = open();
    s.scores[0] = 9;
    give(s, 0);
    hold(s, meter.peak);
    until(s, () => s.over);
    expect(sport.end(s)?.winners).toEqual([0, 2, 4]);
  });

  it('keeps each person on one player with fixed teammates', async () => {
    const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
    expect(m.state.seats).toHaveLength(6);
    const on = m.state.seats[0].on;
    const inputs: Json[][] = Array.from({ length: 120 }, () => []);
    inputs[60][0] = toPad({ swapTaps: 1 });
    await m.advance(inputs);
    expect(m.state.seats[0].on).toBe(on);
    expect(balls(m.state).some((b) => b.has >= 0 || b.side >= 0)).toBe(true);
  });

  it('lets computers score', () => {
    let n = 5;
    const luck: Random = {
      ...random,
      next: () => {
        n = (n * 16807) % 2147483647;
        return n / 2147483647;
      },
    };
    const s = start(6, luck);
    for (let i = 0; i < 900 && s.scores[0] + s.scores[1] === 0; i++)
      step(s, [choose(s, 0, 'hard'), null], luck);
    expect(s.scores[0] + s.scores[1]).toBeGreaterThan(0);
    expect(JSON.stringify(s).length).toBeLessThan(3400);
  });
});
