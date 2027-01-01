import { describe, expect, it } from 'vitest';
import { type Json, type Random, toPad } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  action,
  airOf,
  focus,
  LONG,
  MID,
  meter,
  type State,
  second,
  sport,
  spot,
  start,
  step,
  windowOf,
} from './play';

const fixed = (v: number): Random => ({
  next: () => v,
  int: (a) => a,
  die: () => 1,
  pick: (items) => items[0],
  shuffle: (items) => items.slice(),
});
const random = fixed(0.9);
const PEAK = meter.peak;

type In = Parameters<typeof toPad>[0];
function send(s: State, seat: number, o: In & { main?: boolean; alt?: boolean; swap?: boolean }) {
  const t = s.seats[seat];
  const inputs: unknown[] = [];
  inputs[seat] = toPad({
    ...o,
    taps: t.taps + (o.main ? 1 : 0),
    altTaps: t.alts + (o.alt ? 1 : 0),
    swapTaps: t.swaps + (o.swap ? 1 : 0),
  });
  step(s, inputs, random);
}
const run = (s: State, n: number) => {
  for (let i = 0; i < n; i++) step(s, [], random);
};
const until = (s: State, done: () => boolean) => {
  for (let i = 0; i < 400 && !done(); i++) step(s, [], random);
  expect(done()).toBe(true);
};
const hold = (s: State, seat: number, n: number) => {
  send(s, seat, { main: true, held: true });
  for (let i = 0; i < 200 && s.swing.rise < n - 1; i++) send(s, seat, { held: true });
  send(s, seat, {});
};
const put = (s: State, i: number, d: number, y = MID) =>
  Object.assign(s.p[i], spot(sport.sideOf(i), d, y), { vx: 0, vy: 0 });
const aim = (s: State, seat: number, d: number, y = MID) =>
  send(s, seat, { ...spot(1 - s.seats[seat].side, d, y), pointing: true });

function live(seats = 2) {
  const s = start(7, random, seats);
  until(s, () => s.phase === 'play');
  return s;
}

/** Seat 0 floats a serve to seat 1's player, who bumps and sets it. */
function rallied() {
  const s = live();
  aim(s, 0, 290);
  send(s, 0, { alt: true });
  expect(s.ball.flight).toBe('serve');
  expect(s.ball.recv).toBe(3);
  until(s, () => s.ball.due <= 10);
  send(s, 1, { main: true });
  until(s, () => s.n === 1);
  return s;
}
function setting() {
  const s = rallied();
  until(s, () => s.ball.due <= 10);
  send(s, 1, { main: true });
  until(s, () => s.n === 2);
  return s;
}
/** Keeps side 0's helpers out of the way. */
const bench = (s: State) => {
  for (const i of [1, 2]) {
    put(s, i, 400, 80 + i * 40);
    s.down[i] = 999;
  }
};

describe('volleyball', () => {
  it('serves through the engine', async () => {
    const m = await play(game);
    const inputs: Json[][] = Array.from({ length: 60 }, () => []);
    inputs[50][0] = toPad({ altTaps: 1 });
    await m.advance(inputs);
    expect(m.state.ball.flight).toBe('serve');
  });

  it('serves by itself when the serve clock runs out', () => {
    const s = live();
    expect(action(s, 0)).toBe('Serve');
    run(s, sport.holdClock!.full + 1);
    expect(s.ball.flight).toBe('serve');
  });

  it('gives the point and the next serve to the side that wins the rally', () => {
    const s = live();
    aim(s, 0, 290);
    hold(s, 0, PEAK);
    expect(s.swing.rel).toBe(0);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([1, 0]);
    expect(s.call).toBe('ace');
    until(s, () => s.phase === 'ready');
    expect(sport.sideOf(s.ball.has)).toBe(0);
  });

  it('calls a serve hit long out', () => {
    const s = live();
    aim(s, 0, LONG - 25);
    hold(s, 0, PEAK + 16);
    expect(s.swing.rel).toBe(1);
    expect(s.good).toBe(false);
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([0, 1]);
    expect(s.call).toBe('out');
    until(s, () => s.phase === 'ready');
    expect(sport.sideOf(s.ball.has)).toBe(1);
  });

  it('follows the ball from bump to set to spike', () => {
    const s = rallied();
    const setter = s.ball.recv;
    expect(setter).not.toBe(3);
    expect(s.seats[1].on).toBe(setter);
    expect(action(s, 1)).toBe('Set');
    expect(second(s, 1)).toBe('Lob');
    send(s, 1, { swap: true, pick: 3 });
    expect(s.mate).toBe(3);
    send(s, 1, { main: true });
    until(s, () => s.n === 2);
    expect(s.seats[1].on).toBe(3);
    expect(action(s, 1)).toBe('Spike');
    bench(s);
    put(s, 0, 400, 500);
    aim(s, 1, 250, 300);
    hold(s, 1, PEAK);
    expect(s.ball.flight).toBe('spike');
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([0, 1]);
    expect(s.call).toBe('kill');
  });

  it('widens the green zone after clean touches', () => {
    const s = setting();
    const clean = windowOf(s);
    s.form = 0.2;
    expect(windowOf(s)).toBeLessThan(clean);
  });

  it('stuffs a spike hit into a block', () => {
    const s = setting();
    bench(s);
    put(s, 0, 32, s.ball.ly);
    aim(s, 1, 300, s.ball.ly);
    expect(action(s, 0)).toBe('Block');
    send(s, 1, { main: true, held: true });
    while (s.swing.rise < 12) send(s, 1, { held: true });
    step(
      s,
      [toPad({ taps: s.seats[0].taps + 1 }), toPad({ taps: s.seats[1].taps, held: true })],
      random,
    );
    expect(airOf(s)[0]).toBeGreaterThan(0);
    while (s.swing.rise < PEAK - 1) send(s, 1, { held: true });
    send(s, 1, {});
    until(s, () => s.ball.flight !== 'spike');
    expect(s.ball.flight).toBe('stuff');
    expect(s.to).toBe(1);
  });

  it('lobs over a block', () => {
    const s = setting();
    bench(s);
    put(s, 0, 32, s.ball.ly);
    until(s, () => s.ball.due <= 14);
    send(s, 0, { main: true });
    send(s, 1, { alt: true });
    until(s, () => s.ball.flight === 'lob');
    until(s, () => s.phase === 'pause');
    expect(s.scores).toEqual([0, 1]);
  });

  it('never switches players on defense by itself', () => {
    const s = live();
    aim(s, 0, 230, s.p[4].y);
    send(s, 0, { alt: true });
    expect(s.ball.recv).toBe(4);
    until(s, () => s.n === 1);
    // Once a teammate has played it, control follows the ball.
    expect(s.seats[1].on).toBe(s.ball.recv);
    expect(s.seats[0].on).toBe(0);
    const next = sport.next(s, 0, focus(s, 0));
    send(s, 0, { swap: true });
    expect(s.seats[0].on).toBe(next);
  });

  it('dives for a ball out of reach', () => {
    const s = live();
    aim(s, 0, 290);
    send(s, 0, { alt: true });
    until(s, () => s.ball.due <= 16);
    put(s, 3, 290, MID + 130);
    expect(action(s, 1)).toBe('Dive');
    send(s, 1, { main: true });
    expect(s.p[3].dash).toBeGreaterThan(0);
    until(s, () => s.n === 1 || s.phase === 'pause');
    expect(s.n).toBe(1);
  });

  it('lets a friend on the same side call for the set', () => {
    const s = live(4);
    aim(s, 0, 290, s.p[s.seats[1].on].y);
    send(s, 0, { alt: true });
    expect(s.ball.recv).toBe(s.seats[1].on);
    send(s, 1, { main: true });
    until(s, () => s.n === 1);
    expect(s.seats[3].on).toBe(s.ball.recv);
    expect(second(s, 1)).toBe('Call');
    send(s, 1, { alt: true });
    expect(s.seats[1].ask).toBeGreaterThan(0);
    for (let i = 0; i < 100 && s.n === 1; i++)
      step(s, [null, null, null, choose(s, 3, 'hard')], random);
    expect(s.ball.recv).toBe(s.seats[1].on);
  });

  it('keeps one player each with fixed teammates', () => {
    const s = start(5, random, 2, { control: 'fixed', bots: [null, 'medium'], strength: 'medium' });
    expect(s.seats.length).toBe(6);
    until(s, () => s.phase === 'play');
    const mine = s.seats[0].on;
    send(s, 0, { alt: true });
    expect(second(s, 0)).toBe('Dash');
    for (let i = 0; i < 400 && s.phase === 'play'; i++)
      step(s, [null, choose(s, 1, 'medium')], random);
    expect(s.seats[0].on).toBe(mine);
    expect(s.rally + s.scores[0] + s.scores[1]).toBeGreaterThan(0);
  });

  it('plays a few rallies between computers', () => {
    const s = start(5, random);
    for (let i = 0; i < 500; i++) step(s, [choose(s, 0, 'hard'), choose(s, 1, 'easy')], random);
    expect(s.rally + s.scores[0] + s.scores[1]).toBeGreaterThan(0);
  });
});
