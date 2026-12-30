import { describe, expect, it } from 'vitest';
import { isRed, type PlayingCard, parseCards, rankValue } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { pileOf, worth } from './rules';

/** A match with the given hands and piles, as far along as the hands say. */
async function at(a: string, b: string, red = '8D 5H', black = '3C 6S') {
  const m = await play(game);
  m.state.hands = [parseCards(a), parseCards(b)];
  m.state.piles = [parseCards(red), parseCards(black)];
  m.state.opening = m.state.piles.map((p) => p.slice());
  m.state.played = Array.from({ length: 16 - m.state.hands.flat().length }, (_, i) => ({
    seat: i % 2,
    card: '2C' as PlayingCard,
    took: 0,
  }));
  return m;
}

async function finishHand(m: Awaited<ReturnType<typeof at>>) {
  while (!m.state.over) await m.move(['play', m.state.hands[m.state.turn][0]]);
}

describe('unseat', () => {
  it('deals one card of every rank to each seat and two to each pile', async () => {
    for (let seed = 1; seed <= 8; seed++) {
      const m = await play(game, { seed: String(seed) });
      for (const h of m.state.hands) {
        expect(h.map(rankValue).sort((x, y) => x - y)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
        const red = h.filter(isRed).length;
        expect(red >= 2 && red <= 6).toBe(true);
      }
      m.state.piles.forEach((p, i) => {
        expect(p.map(pileOf)).toEqual([i, i]);
      });
      expect(new Set([...m.state.hands.flat(), ...m.state.piles.flat()]).size).toBe(20);
      expect(m.turn).toEqual([0]);
    }
  });

  it('hides the other hand', async () => {
    const m = await play(game);
    expect(m.manifest.shared).toBe(false);
    const v = await m.view(0);
    expect(v.cards).toEqual(m.state.hands[0]);
    expect(v.left).toEqual([8, 8]);
    const text = JSON.stringify(v);
    for (const c of m.state.hands[1]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('pays the whole pile for a higher card, which starts the next pile', async () => {
    const m = await at('7D 2S 3H', '9H 4C 6D');
    await m.move(['play', '7D']);
    expect(m.state.taken).toEqual([13, 0]);
    expect(m.state.piles[0]).toEqual(['7D']);
    expect(m.turn).toEqual([1]);
    await m.move(['play', '9H']);
    expect(m.state.taken).toEqual([13, 7]);
  });

  it('adds a lower or equal card to the pile', async () => {
    const m = await at('2S 3H 9C', '6C 4C 7H');
    await m.move(['play', '2S']);
    expect(m.state.piles[1]).toEqual(['3C', '6S', '2S']);
    await m.move(['play', '6C']);
    expect(m.state.taken).toEqual([0, 11]);
    await m.move(['play', '9C']);
    expect(m.state.taken).toEqual([6, 11]);

    const n = await at('5D 3H', '4C 7H');
    await n.move(['play', '5D']);
    expect(n.state.taken).toEqual([0, 0]);
    expect(worth(n.state.piles[0])).toBe(18);
  });

  it('refuses bad moves', async () => {
    const m = await at('4S 2C', '3S 8C');
    expect(await m.refused(['play', '3S'])).toMatch(/hand/);
    expect(await m.refused(['play', 7])).toMatch(/hand/);
    expect(await m.refused(['play', '3S'], 1)).toMatch(/turn/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('waits for both players, then swaps who plays first', async () => {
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
    expect(m.state.taken).toEqual([0, 0]);
    expect(m.state.played).toEqual([]);
    expect(m.state.hands[0]).toHaveLength(8);
    expect(m.turn).toEqual([1]);
  });

  it('ends after the last hand with the higher total', async () => {
    const m = await at('9H', '2S');
    m.state.hand = 1;
    m.state.scores = [30, 30];
    await finishHand(m);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);

    const d = await at('9H', '2S');
    d.state.hand = 1;
    d.state.scores = [20, 33];
    await finishHand(d);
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

  it('takes the rich pile at the end of a hand', async () => {
    const m = await at('7H', '9S 4D', '8D 5H', '8C 6S');
    m.state.played = [];
    for (const r of [2, 3, 5, 6, 8, 9]) {
      m.state.played.push({ seat: 0, card: `${r}D` as PlayingCard, took: 0 });
      m.state.played.push({ seat: 1, card: `${r}C` as PlayingCard, took: 0 });
    }
    m.state.played.push({ seat: 0, card: '4S', took: 0 });
    await m.move(['play', '7H']);
    expect(await m.bot(1, 'hard')).toEqual(['play', '9S']);
  });
});
