import { describe, expect, it } from 'vitest';
import { type Point, toShot } from 'zolvery';
import { play } from 'zolvery/test';
import {
  atNear,
  C,
  dealt,
  dist,
  FAST,
  flick,
  INNER,
  INTO,
  LINE,
  MID,
  MIDDLE,
  MOST_ROUNDS,
  paceOf,
  pullFor,
  R,
  reachOf,
  SLOW,
  type State,
  spotAt,
  start,
  totals,
  worth,
} from './board';
import { opening } from './bot';
import { game } from './game';
import summary from './summary';

const from = (s: State) => play<typeof game>({ ...game, setup: () => s }, { seats: s.seats });
/** A flick from `at` on `quarter` toward `to` that would run `d` on open board. */
const shot = (quarter: number, to: Point, d: number, at = 0, pace = 100) => {
  const o = spotAt(quarter, at);
  return { ...toShot(to[0] - o[0], to[1] - o[1], pullFor(d, pace) / 1000), at };
};
/** The same from the middle of the line of whoever shoots next, allowing for the pace. */
const next = (s: State, d: number) => shot(s.quarter, MID, d, 0, paceOf(s));
const SHORT = shot(0, MID, 100);
const last = (s: State) => s.replays.recent[s.replays.recent.length - 1];

describe('crokinole', () => {
  it('scores by ring and gives a disc on a line the lower value', () => {
    expect(worth([C, C + INNER - R - 1])).toBe(15);
    expect(worth([C, C + INNER - R + 1])).toBe(10);
    expect(worth([C, C + MIDDLE - R + 1])).toBe(5);
    expect(worth([C, C + LINE - R + 1])).toBe(0);
    expect(totals([[C + 80, C], [C, C + 220], null], [0, 1])).toEqual([15, 30]);
  });

  it('finds each start again from its place', () => {
    for (let q = 0; q < 4; q++)
      for (let at = -100; at <= 100; at += 7) expect(atNear(q, spotAt(q, at))).toBe(at);
  });

  it('takes turns, sinks twenties, and clears short discs', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(true);
    expect(await m.refused(['flick', { ...SHORT, at: 101 }])).toMatch(/your line/);
    await m.move(['flick', SHORT]);
    expect(last(m.state).foul).toBe('short');
    expect(m.state.spots[0]).toBeNull();
    expect(m.turn).toEqual([1]);
    await m.move(['flick', next(m.state, LINE + INTO)]);
    expect(m.state.sunk).toEqual([0, 1]);
    await m.move(['flick', next(m.state, 360)]);
    expect(worth(m.state.spots[2]!)).toBe(15);
  });

  it('must hit an opposing disc', async () => {
    const s = start(30);
    s.spots[1] = [C + 200, C];
    s.left = [6, 5];
    const m = await from(s);
    await m.move(['flick', shot(0, MID, LINE + 55)]);
    expect(last(m.state).foul).toBe('miss');
    expect(m.state.sunk).toEqual([0, 0]);

    const t = start(30);
    t.spots[1] = [C, C - 250];
    flick(t, shot(0, MID, 1900));
    expect(last(t).foul).toBeUndefined();
    expect(t.spots[1]).toBeNull();
    expect(t.spots[0]).not.toBeNull();
  });

  it('counts a hit made through one of its own discs', () => {
    const s = start(30);
    s.left = [5, 5];
    s.spots[0] = [C, C + 220];
    s.spots[1] = [C, C + 100];
    flick(s, shot(0, MID, 1200));
    expect(last(s).foul).toBeUndefined();
    expect(dist(s.spots[1] ?? [0, 0], [C, C + 100])).toBeGreaterThan(20);
  });

  it('pays the difference and passes the opening shot', async () => {
    const s = start(50);
    s.sunk = [1, 0];
    s.spots[1] = [C + 350, C];
    s.left = [0, 1];
    s.quarter = 2;
    const m = await from(s);
    await m.move(['flick', shot(2, MID, 100)]);
    expect(m.state.scores).toEqual([15, 0]);
    expect(m.state.round).toBe(2);
    expect(m.state.left).toEqual([6, 6]);
    expect(m.state.sunk).toEqual([0, 0]);
    expect(m.turn).toEqual([1]);
    expect((await m.summary(summary))?.scores).toEqual([15, 0]);
  });

  it('ends at the target or after the last round', async () => {
    const s = start(30);
    s.scores = [20, 10];
    s.sunk = [1, 0];
    s.left = [0, 1];
    s.quarter = 2;
    const m = await from(s);
    await m.move(['flick', shot(2, MID, 100)]);
    expect(m.result?.winners).toEqual([0]);

    const t = start(100);
    t.round = MOST_ROUNDS;
    t.scores = [0, 10];
    t.left = [1, 0];
    flick(t, SHORT);
    expect(t.over).toBe(true);
  });

  it('plays doubles around the board', async () => {
    const m = await play(game, { seats: 4 });
    expect(m.state.left).toEqual([4, 4, 4, 4]);
    for (const seat of [0, 1, 2, 3, 0]) {
      expect(m.turn).toEqual([seat]);
      await m.move(['flick', next(m.state, LINE + INTO)]);
    }
    expect(m.state.sunk).toEqual([3, 2]);
    expect(m.state.left).toEqual([2, 3, 3, 3]);

    const s = start(30, 4);
    s.scores = [0, 20];
    s.sunk = [0, 1];
    s.left = [0, 0, 0, 1];
    s.quarter = 3;
    const end = await from(s);
    await end.move(['flick', shot(3, MID, 100)]);
    expect(end.result?.winners).toEqual([1, 3]);
    expect(end.result?.label).toMatch(/Winning team/);
  });

  it('lets one player face a pair with three', async () => {
    const m = await play(game, { seats: 3 });
    expect(m.state.left).toEqual([8, 4, 4]);
    for (const seat of [0, 1, 0, 2, 0]) {
      expect(m.turn).toEqual([seat]);
      await m.move(['flick', shot(m.state.quarter, MID, 100)]);
    }
  });

  it('deals both sides the same varied discs', async () => {
    const m = await play(game);
    const deal = m.state.deal;
    expect(deal).toHaveLength(6);
    for (const d of deal) {
      expect(d.pace).toBeGreaterThanOrEqual(SLOW);
      expect(d.pace).toBeLessThanOrEqual(FAST);
    }
    const paces = deal.map((d) => d.pace);
    expect(Math.max(...paces) - Math.min(...paces)).toBeGreaterThan(35);
    expect(dealt(m.state)).toEqual(deal[0]);
    await m.move(['flick', SHORT]);
    expect(dealt(m.state)).toEqual(deal[0]);
    await m.move(['flick', shot(2, MID, 100)]);
    expect(dealt(m.state)).toEqual(deal[1]);
  });

  it('sinks every disc at its own pull and no single pull sinks them all', () => {
    const sinks = (pace: number, pull: number) => {
      const s = start(30);
      s.deal[0].pace = pace;
      flick(s, { x: 0, y: -1000, power: pull });
      return s.sunk[0] === 1;
    };
    for (let pace = SLOW; pace <= FAST; pace += 5) {
      const pull = pullFor(LINE + INTO, pace);
      expect(sinks(pace, pull)).toBe(true);
      expect(Math.abs(reachOf(pull, pace) - LINE - INTO)).toBeLessThan(3);
    }
    for (let pull = 300; pull <= 560; pull += 10)
      expect(sinks(SLOW, pull) && sinks(FAST, pull)).toBe(false);
    // Shots at an opposing disc keep one pace.
    const s = start(30);
    s.deal[0].pace = FAST;
    s.spots[1] = [C + 200, C];
    expect(paceOf(s)).toBe(100);
  });

  it('starts an open aim beside the hole', async () => {
    for (let g = 0; g < 5; g++) {
      const m = await play(game);
      for (const d of m.state.deal) {
        const s = start(30);
        s.deal[0] = d;
        const o = opening(s);
        expect(o.at).toBe(d.at);
        expect(dist(o.to, MID)).toBeGreaterThan(30);
        flick(s, shot(0, o.to, LINE + INTO, o.at, d.pace));
        expect(last(s).twenties).toEqual([]);
        expect(last(s).foul).toBeUndefined();
      }
    }
  });

  it('offers a sensible first aim', () => {
    const s = start(30);
    const o = opening(s);
    flick(s, shot(0, o.to, o.d, o.at));
    expect(last(s).foul).toBeUndefined();
    const reply = opening(s);
    flick(s, shot(2, reply.to, reply.d, reply.at));
    expect(last(s).foul).toBeUndefined();
  });

  it('plays a round between computers', async () => {
    const m = await play(game, { seats: 4 });
    for (let i = 0; i < 16; i++) await m.move((await m.bot(undefined, 'medium'))!);
    expect(m.state.round).toBe(2);
    expect(m.turn).toEqual([1]);
  });
});
