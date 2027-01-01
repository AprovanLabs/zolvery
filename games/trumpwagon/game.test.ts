import { describe, expect, it } from 'vitest';
import { flood, parseCards, rankValue, type Suit } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { ahead, makeLand } from './map';
import { ground, makeIsland, outlines } from './regions';
import { HAND, legal, stops, type Taken, toPlay, trumpOf } from './rules';

const seed = (i: number) => chance((i + 1).toString(16).padStart(64, '0'));

// A small map: 0 joins 1, 2, and 3; 4 joins only 1; 5 joins 2 and 3.
const NEAR = [[1, 2, 3], [0, 4], [0, 5], [0, 5], [1], [2, 3]];
const SUITS: Suit[] = ['H', 'S', 'C', 'D', 'H', 'S'];
const POINTS = [0, 1, 2, 3, 2, 1];

async function at(...hands: string[]) {
  const m = await play(game, { seats: hands.length });
  m.state.land = {
    width: 600,
    height: 400,
    at: NEAR.map((_, i) => [i * 100, 100]),
    near: NEAR,
    suits: SUITS,
    points: POINTS,
    start: 0,
  };
  m.state.route = [0];
  m.state.hands = hands.map(parseCards);
  m.state.leader = 0;
  m.match.turn = [0];
  return m;
}

async function finishHand(m: Awaited<ReturnType<typeof at>>) {
  while (!m.state.over) {
    const s = m.state;
    if (s.driver >= 0) await m.move(['drive', stops(s)[0]]);
    else await m.move(['play', legal(s.hands[toPlay(s)], s.trick)[0]]);
  }
}

describe('trumpwagon map', () => {
  it('makes one island where every region has two neighbors', () => {
    for (let i = 0; i < 4; i++) {
      const isle = makeIsland(seed(i), { rows: [[3, 4, 5, 4]] });
      expect(flood(ground(isle.near), 0, () => true)).toHaveLength(isle.at.length - 1);
      isle.near.forEach((n, k) => {
        expect(n.length).toBeGreaterThanOrEqual(2);
        for (const j of n) expect(isle.near[j]).toContain(k);
      });
      for (const [x, y] of outlines(isle.at).flat()) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(isle.width);
        expect(y).toBeLessThanOrEqual(isle.height);
      }
    }
  });

  it('gives every region a suit and one to three points', () => {
    const land = makeLand(seed(3), HAND);
    expect(makeLand(seed(3), HAND)).toEqual(land);
    expect(new Set(land.suits).size).toBe(4);
    land.points.forEach((p, i) => {
      if (i === land.start) expect(p).toBe(0);
      else expect([1, 2, 3]).toContain(p);
    });
    expect(land.near[land.start].length).toBeGreaterThanOrEqual(3);
  });

  it('offers unvisited neighbors, or the nearest unvisited regions', () => {
    expect(ahead(NEAR, [0])).toEqual([1, 2, 3]);
    expect(ahead(NEAR, [2, 0])).toEqual([1, 3]);
    expect(ahead(NEAR, [0, 1, 4])).toEqual([2, 3]);
    expect(ahead(NEAR, [0, 1, 2, 3, 4, 5])).toEqual([]);
  });
});

describe('trumpwagon', () => {
  it('deals eight cards each from a trimmed pack', async () => {
    for (const [seats, low] of [
      [2, 9],
      [3, 8],
      [4, 6],
    ]) {
      const m = await play(game, { seats });
      const all = m.state.hands.flat();
      expect(new Set(all).size).toBe(seats * HAND);
      for (const c of all) expect(rankValue(c)).toBeGreaterThanOrEqual(low);
      expect(m.state.route).toEqual([m.state.land.start]);
    }
  });

  it('hides other hands', async () => {
    const m = await play(game, { seats: 3 });
    expect(m.manifest.shared).toBe(false);
    const v = await m.view(0);
    expect(v.cards).toEqual(m.state.hands[0]);
    expect(v.left).toEqual([8, 8, 8]);
    const text = JSON.stringify(v);
    for (const c of m.state.hands[1]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('lets the winner drive, score, and set the next trump', async () => {
    const m = await at('AS KC QD', '9H KD QC');
    await m.move(['play', 'AS']);
    await m.move(['play', '9H']);
    expect(m.state.done[0]).toMatchObject({ winner: 1, trump: 'H' });
    expect(m.state.driver).toBe(1);
    expect(m.turn).toEqual([1]);
    expect(await m.refused(['play', 'KD'])).toMatch(/Drive/);
    expect(await m.refused(['drive', 4])).toMatch(/can't go/);
    expect(await m.refused(['drive', 'x'])).toMatch(/can't go/);
    await m.move(['drive', 3]);
    expect(m.state.taken).toEqual([0, 3]);
    expect(trumpOf(m.state)).toBe('D');
    // Two players take turns leading.
    expect(m.turn).toEqual([1]);
  });

  it('passes the lead between two players even when the leader wins', async () => {
    const m = await at('AS KC', 'KS QC');
    await m.move(['play', 'AS']);
    await m.move(['play', 'KS']);
    await m.move(['drive', 2]);
    expect(m.turn).toEqual([1]);
  });

  it('gives the lead to the winner with three players', async () => {
    const m = await at('KS KC', '9H QC', 'AS JC');
    await m.move(['play', 'KS']);
    await m.move(['play', '9H']);
    expect(await m.refused(['play', 'JC'])).toMatch(/Follow spades/);
    await m.move(['play', 'AS']);
    await m.move(['drive', 2]);
    expect(m.state.taken).toEqual([0, 2, 0]);
    expect(m.turn).toEqual([1]);
  });

  it('drives by itself when one way is open', async () => {
    const m = await at('AS KC', 'KS QC');
    m.state.route = [0, 1];
    await m.move(['play', 'AS']);
    await m.move(['play', 'KS']);
    expect(m.state.route).toEqual([0, 1, 4]);
    expect(m.state.taken).toEqual([2, 0]);
  });

  it('refuses bad moves', async () => {
    const m = await at('AS KC', 'KS QC');
    expect(await m.refused(['play', 'KS'])).toMatch(/hand/);
    expect(await m.refused(['play', 7])).toMatch(/hand/);
    expect(await m.refused(['drive', 1])).toMatch(/Win a trick/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('takes the richest stop on the last trick and ends the match', async () => {
    const m = await at('AS', 'KS');
    const old: Taken = { plays: [], winner: 0, trump: 'H' };
    m.state.done = Array(HAND - 1).fill(old);
    m.state.hand = 1;
    m.state.scores = [10, 12];
    await m.move(['play', 'AS']);
    await m.move(['play', 'KS']);
    expect(m.state.route).toEqual([0, 3]);
    expect(m.state.scores).toEqual([13, 12]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('waits for everyone before the next hand', async () => {
    const m = await play(game);
    const first = m.state.leader;
    await finishHand(m);
    expect(m.result).toBeNull();
    expect(new Set(m.state.route).size).toBe(HAND + 1);
    expect(m.state.scores).toEqual(m.state.taken);
    expect(m.turn).toEqual([0, 1]);
    await m.move(['next'], 1);
    expect(m.turn).toEqual([0]);
    await m.move(['next'], 0);
    expect(m.state.hand).toBe(1);
    expect(m.state.taken).toEqual([0, 0]);
    expect(m.turn).toEqual([1 - first]);
  });

  it('finishes at every strength and table size', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'], settings: { length: 'one' } });
      await m.autoplay(level);
      expect(m.state.history).toHaveLength(1);
    }
    for (const seats of [3, 4]) {
      const m = await play(game, { seats, settings: { length: 'one' } });
      await m.autoplay('medium');
      expect(m.state.history).toHaveLength(1);
    }
  });

  it('wins the last trick when it can', async () => {
    const m = await at('TS', '9S QS');
    m.state.done = Array(HAND - 1).fill({ plays: [], winner: 0, trump: 'H' });
    await m.move(['play', 'TS']);
    expect(await m.bot(1, 'hard')).toEqual(['play', 'QS']);
  });
});
