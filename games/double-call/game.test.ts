import { describe, expect, it } from 'vitest';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose, gain, solver } from './bot';
import { game } from './game';
import {
  CARDS,
  type Call,
  left,
  pick,
  ROUNDS,
  type Round,
  scores,
  see,
  settle,
  sideOf,
  start,
} from './rules';

const round = (a: number, x: Call, b: number, y: Call): Round => [
  { card: a, call: x },
  { card: b, call: y },
];

async function playAll(rounds: Round[]) {
  const m = await play(game);
  for (const [a, b] of rounds) {
    await m.move(['pick', a], 0);
    await m.move(['pick', b], 1);
  }
  return m;
}

describe('double call', () => {
  it('splits the cards into low and high', () => {
    expect(CARDS.map(sideOf)).toEqual([...Array(4).fill('low'), ...Array(4).fill('high')]);
  });

  it('pays the hider the card on a miss and the caller 4 on a hit', () => {
    const r = round(7, 'low', 2, 'low');
    expect(settle(r, 0)).toEqual({ to: 0, points: 7, caught: false });
    expect(settle(r, 1)).toEqual({ to: 0, points: 4, caught: true });
    expect(scores([r])).toEqual([11, 0]);
    expect(scores([round(1, 'high', 8, 'high')])).toEqual([5, 0]);
    expect(scores([round(3, 'low', 6, 'high')])).toEqual([3, 6]);
  });

  it('keeps a choice hidden until both have chosen', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(false);
    expect(m.turn).toEqual([0, 1]);
    await m.move(['pick', { card: 6, call: 'low' }], 1);
    expect(m.turn).toEqual([0]);
    expect(await m.view(1)).toEqual({
      rounds: [],
      mine: { card: 6, call: 'low' },
      ready: [false, true],
    });
    for (const seat of [0, null])
      expect(await m.view(seat)).toEqual({ rounds: [], mine: null, ready: [false, true] });
    await m.refused(['pick', { card: 5, call: 'high' }], 1);

    await m.move(['pick', { card: 2, call: 'high' }], 0);
    expect(await m.view(null)).toEqual({
      rounds: [round(2, 'high', 6, 'low')],
      mine: null,
      ready: [false, false],
    });
    expect(m.turn).toEqual([0, 1]);
  });

  it('refuses bad choices', async () => {
    const m = await playAll([round(3, 'low', 5, 'low')]);
    for (const card of [3, 0, 9, 2.5, '4', null])
      expect(await m.refused(['pick', { card, call: 'low' }])).toMatch(/hand/);
    expect(await m.refused(['pick', null])).toMatch(/hand/);
    expect(await m.refused(['pick', { card: 4, call: 'middle' }])).toMatch(/high or low/);
    await m.move(['pick', { card: 5, call: 'low', extra: 1 } as any], 0);
    expect(m.state.picks[0].vote).toEqual({ card: 5, call: 'low' });
  });

  it('ends after six rounds with two cards left each', async () => {
    const m = await playAll([1, 2, 3, 4, 5, 6].map((c) => round(c, sideOf(c), c, 'high')));
    expect(m.state.rounds).toHaveLength(ROUNDS);
    expect(left(m.state.rounds, 0)).toEqual([7, 8]);
    expect(scores(m.state.rounds)).toEqual([34, 8]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('draws on equal totals', async () => {
    const m = await playAll([1, 2, 3, 4, 5, 6].map((c) => round(c, sideOf(c), c, sideOf(c))));
    expect(m.result).toEqual({ winners: [] });
  });
});

describe('double call bot', () => {
  it('finishes at every strength', async () => {
    const a = await play(game, { seats: ['easy', 'medium'] });
    await a.autoplay();
    expect(a.state.rounds).toHaveLength(ROUNDS);
    const b = await play(game, { seats: ['hard', 'easy'] });
    await b.autoplay('hard');
    expect(b.state.rounds).toHaveLength(ROUNDS);
  });

  it('ignores a hidden choice', async () => {
    const moves = [];
    for (const card of [1, 8]) {
      const m = await play(game);
      await m.move(['pick', { card, call: sideOf(card) }], 0);
      moves.push(await m.bot(1, 'hard'));
    }
    expect(moves[0]).toEqual(moves[1]);
  });

  it('finds a mix that neither side can beat', () => {
    const solve = solver();
    for (const hand of [CARDS, [1, 2, 3, 8], [2, 7, 8], [1, 2, 3], [5, 6, 7, 8]]) {
      const m = solve(hand);
      const worth = (i: number, q: number) => m.after[i] + gain(hand[i], q);
      const mixed = (q: number) => hand.reduce((s, _, i) => s + m.hide[i] * worth(i, q), 0);
      for (let i = 0; i < hand.length; i++) expect(worth(i, m.high)).toBeLessThan(m.value + 1e-6);
      for (const q of [0, 1]) expect(mixed(q)).toBeGreaterThan(m.value - 1e-6);
    }
  });

  it('calls the only side left', async () => {
    const m = await playAll([5, 6, 7, 8].map((c) => round(c, 'low', c - 4, 'high')));
    expect(await m.bot(1, 'hard')).toMatchObject(['pick', { call: 'low' }]);
    expect(await m.bot(0, 'hard')).toMatchObject(['pick', { call: 'high' }]);
  });

  it('punishes a player who always calls high', () => {
    const random = chance('ab'.repeat(32));
    let won = 0;
    for (let g = 0; g < 20; g++) {
      const s = start();
      for (let r = 0; r < ROUNDS; r++) {
        pick(s, 0, choose(see(s, 0), 0, 'hard', random));
        pick(s, 1, { card: random.pick(left(s.rounds, 1)), call: 'high' });
      }
      const [a, b] = scores(s.rounds);
      if (a > b) won++;
    }
    expect(won).toBeGreaterThan(12);
  });
});
