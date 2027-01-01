import { describe, expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from './bot';
import { game } from './game';
import {
  cellOf,
  choices,
  gain,
  lineup,
  outcome,
  SET,
  type State,
  scores,
  start,
  walk,
} from './rules';
import summary from './summary';

/** A two-player lane where every stop is worth 1 and kinds repeat in order. */
async function plain() {
  const m = await play(game);
  m.state.kinds = m.state.kinds.map((_, i) => i % 3);
  m.state.worth = m.state.worth.map(() => 1);
  return m;
}

describe('loiter lane', () => {
  it('lays out a longer lane for more players', async () => {
    for (const [seats, length, stops] of [
      [2, 20, 4],
      [3, 24, 3],
      [4, 30, 3],
    ]) {
      const m = await play(game, { seats });
      const s = m.state;
      expect(m.manifest.shared).toBe(true);
      expect(s.worth).toHaveLength(length);
      const half = (h: number[]) => h.slice().sort().join('');
      expect(half(s.worth.slice(0, length / 2))).toBe(half(s.worth.slice(length / 2)));
      for (let i = 1; i < length; i++) expect(s.kinds[i]).not.toBe(s.kinds[i - 1]);
      expect(s.walkers.every((w) => w.left === stops && w.at < 0)).toBe(true);
      const order = s.walkers.map((w) => w.seat);
      expect(order.slice(seats)).toEqual(order.slice(0, seats).reverse());
      expect(m.turn).toEqual([0]);
    }
  });

  it('winds back and forth', () => {
    expect([0, 4, 5, 9, 10].map((i) => cellOf(i, 5))).toEqual([0, 4, 9, 5, 10]);
  });

  it('moves whoever is furthest back', async () => {
    const m = await plain();
    for (const to of [6, 3, 9, 12]) await m.move(['walk', to]);
    // Walkers belong to seats 0, 1, 1, 0.
    expect(m.state.mover).toBe(1);
    expect(m.turn).toEqual([1]);
    expect(lineup(m.state, 4)[0]).toBe(1);
    expect(lineup(m.state, 7)[0]).toBe(0);
    await m.move(['walk', 4]);
    expect(m.state.mover).toBe(1);
    await m.move(['walk', 7]);
    expect(m.state.mover).toBe(0);
    expect(choices(m.state)).not.toContain(7);
    expect(choices(m.state)).toContain(8);
  });

  it('refuses bad moves', async () => {
    const m = await plain();
    await m.move(['walk', 5]);
    expect(await m.refused(['walk', 5])).toMatch(/taken/);
    expect(await m.refused(['walk', 20])).toMatch(/Pick/);
    expect(await m.refused(['walk', '3'])).toMatch(/Pick/);
    expect(await m.refused(['walk', 3], 0)).toMatch(/turn/);
    for (const to of [6, 7, 8]) await m.move(['walk', to]);
    expect(await m.refused(['walk', 2])).toMatch(/forward/);
  });

  it('adds a bonus for each set of three kinds', async () => {
    const m = await plain();
    m.state.finds[0] = [1, 1, 0];
    expect(gain(m.state, 0, 0)).toBe(1);
    expect(gain(m.state, 0, 2)).toBe(1 + SET);
    await m.move(['walk', 2]);
    expect(m.state.last).toEqual({ walker: 0, from: -4, to: 2, set: true, stranded: [] });
    expect(scores(m.state)).toEqual([1 + SET, 0]);
    const sum = await m.summary(summary);
    expect(sum).toMatchObject({ scores: [1 + SET, 0], unit: 'points', note: '15 stops left' });
  });

  it('sends home walkers with nowhere to go', async () => {
    const m = await plain();
    for (const to of [19, 18, 17]) await m.move(['walk', to]);
    expect(m.state.mover).toBe(3);
    await m.move(['walk', 16]);
    expect(m.state.last!.stranded).toEqual([3, 2, 1, 0]);
    expect(m.state.mover).toBe(-1);
    // Two points each, and seat 1 stayed nearer the start.
    expect(scores(m.state)).toEqual([2, 2]);
    expect(m.result).toEqual({ winners: [1], label: 'Tie won by staying nearer the start' });
  });

  it('gives the win to the highest score', async () => {
    const m = await plain();
    m.state.worth[19] = 4;
    for (const to of [19, 18, 17, 16]) await m.move(['walk', to]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });
});

type Player = (s: State, seat: number, r: Random) => number;
const bot =
  (level: Strength): Player =>
  (s, seat, r) =>
    choose(s, seat, level, r);
const grab: Player = (s, seat) =>
  choices(s).reduce((a, b) => (gain(s, seat, b) > gain(s, seat, a) ? b : a));

function share(a: Player, b: Player, seats: number, games: number) {
  const r = chance('cd'.repeat(32));
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = start(seats, r);
    const me = g % seats;
    while (s.mover >= 0) {
      const t = s.walkers[s.mover].seat;
      walk(s, t, (t === me ? a : b)(s, t, r));
    }
    if (outcome(s)!.winners.includes(me)) won++;
  }
  return won / games;
}

describe('loiter lane bot', () => {
  it('finishes at every table size', async () => {
    for (const seats of [2, 3, 4]) {
      const m = await play(game, { seats });
      await m.autoplay(seats === 4 ? 'hard' : 'medium');
      expect(m.state.mover).toBe(-1);
      expect(m.result!.winners).toHaveLength(1);
    }
  });

  it('takes the richest stop on its last move', async () => {
    const m = await plain();
    for (const w of m.state.walkers) w.left = 0;
    m.state.walkers[0].left = 1;
    m.state.worth[13] = 4;
    for (const level of ['medium', 'hard'] as const)
      expect(await m.bot(0, level)).toEqual(['walk', 13]);
  });

  it('beats grabbing the richest stop', () => {
    expect(share(bot('easy'), grab, 2, 40)).toBeGreaterThan(0.6);
    expect(share(bot('medium'), grab, 4, 20)).toBeGreaterThan(0.5);
  });
});
