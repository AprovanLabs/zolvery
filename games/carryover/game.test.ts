import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards, rankValue } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { legal, toPlay } from './rules';

/** A match with the given hands, as far along as their length says. */
async function at(a: string, b: string, leader = 0) {
  const m = await play(game);
  m.state.hands = [parseCards(a), parseCards(b)];
  m.state.done = Array.from({ length: 9 - m.state.hands[0].length }, () => ({
    plays: [
      { seat: 0, card: '2C' as PlayingCard },
      { seat: 1, card: '2H' as PlayingCard },
    ],
    winner: 0,
    points: 0,
  }));
  m.state.leader = leader;
  m.match.turn = [leader];
  return m;
}

async function finishHand(m: Awaited<ReturnType<typeof at>>) {
  while (!m.state.over) {
    const s = toPlay(m.state);
    await m.move(['play', legal(m.state.hands[s], m.state.trick)[0]]);
  }
}

describe('carryover', () => {
  it('deals each seat one card of every rank', async () => {
    const m = await play(game);
    for (const h of m.state.hands)
      expect(h.map(rankValue).sort((x, y) => x - y)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(m.state.hands.flat()).size).toBe(18);
    expect(m.state.prize).toBe(5);
    expect(m.turn).toEqual([0]);
  });

  it('hides the other hand', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(false);
    const v = await m.view(0);
    expect(v.cards).toEqual(m.state.hands[0]);
    expect(v.left).toEqual([9, 9]);
    const text = JSON.stringify(v);
    for (const c of m.state.hands[1]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('pays the prize and carries the winning card over', async () => {
    const m = await at('4S 9H 2C', '8S 3H 5C');
    await m.move(['play', '4S']);
    expect(m.turn).toEqual([1]);
    await m.move(['play', '8S']);
    expect(m.state.taken).toEqual([0, 5]);
    expect(m.state.prize).toBe(8);
    expect(m.turn).toEqual([1]);
    await m.move(['play', '3H']);
    await m.move(['play', '9H']);
    expect(m.state.taken).toEqual([8, 5]);
    expect(m.state.prize).toBe(9);
    expect(m.turn).toEqual([0]);
  });

  it('passes the lead even when the leader wins', async () => {
    const m = await at('9S 2C', '3S 5C');
    await m.move(['play', '9S']);
    await m.move(['play', '3S']);
    expect(m.state.taken).toEqual([5, 0]);
    expect(m.turn).toEqual([1]);
  });

  it('makes players follow suit and lets the lead beat other suits', async () => {
    const m = await at('4S 2C 6H', '3S TC 8H');
    await m.move(['play', '4S']);
    expect(await m.refused(['play', 'TC'])).toMatch(/spades/);
    await m.move(['play', '3S']);
    await m.move(['play', '8H']);
    await m.move(['play', '6H']);
    const n = await at('4S 2C', 'TC 8H');
    await n.move(['play', '4S']);
    await n.move(['play', 'TC']);
    expect(n.state.taken).toEqual([5, 0]);
    expect(n.state.prize).toBe(4);
  });

  it('refuses bad moves', async () => {
    const m = await at('4S 2C', '3S TC');
    expect(await m.refused(['play', '3S'])).toMatch(/hand/);
    expect(await m.refused(['play', 7])).toMatch(/hand/);
    expect(await m.refused(['play', '3S'], 1)).toMatch(/turn/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('waits for both players, then swaps the first lead', async () => {
    const m = await play(game);
    await finishHand(m);
    expect(m.result).toBeNull();
    expect(m.state.scores).toEqual(m.state.taken);
    expect(m.turn).toEqual([0, 1]);
    expect(await m.refused(['play', '2S'])).toMatch(/over/);
    await m.move(['next'], 1);
    expect(m.turn).toEqual([0]);
    await m.move(['next'], 0);
    expect(m.state.hand).toBe(1);
    expect(m.state.prize).toBe(5);
    expect(m.state.taken).toEqual([0, 0]);
    expect(m.state.hands[0]).toHaveLength(9);
    expect(m.turn).toEqual([1]);
  });

  it('ends after the last hand with the higher total', async () => {
    const m = await at('9S', '3S');
    m.state.hand = 1;
    m.state.scores = [30, 30];
    await m.move(['play', '9S']);
    await m.move(['play', '3S']);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);

    const d = await at('9S', '3S');
    d.state.hand = 1;
    d.state.scores = [25, 30];
    await d.move(['play', '9S']);
    await d.move(['play', '3S']);
    expect(d.result).toEqual({ winners: [] });
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(m.state.history).toHaveLength(2);
    }
    const long = await play(game, { settings: { length: 'four' } });
    await long.autoplay('easy');
    expect(long.state.history).toHaveLength(4);
  });

  it('takes a big prize on the last trick but one', async () => {
    const m = await at('6S 2C', '9S 4S', 0);
    m.state.prize = 10;
    await m.move(['play', '6S']);
    expect(await m.bot(1, 'hard')).toEqual(['play', '9S']);
  });
});
