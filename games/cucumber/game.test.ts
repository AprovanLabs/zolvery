import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards, rankValue } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { legal, toPlay } from './rules';

/** A match with the given hands, as far along as their length says. */
async function at(hands: string[], bonus = false) {
  const m = await play(game, { seats: hands.length, settings: { bonus } });
  m.state.hands = hands.map(parseCards);
  m.state.done = Array.from({ length: 7 - m.state.hands[0].length }, () => ({
    plays: hands.map((_, seat) => ({ seat, card: '2C' as PlayingCard })),
    winner: 0,
  }));
  return m;
}

describe('cucumber', () => {
  it('deals seven cards in order and hides the rest', async () => {
    const m = await play(game, { seats: 7 });
    expect(new Set(m.state.hands.flat()).size).toBe(49);
    for (const h of m.state.hands) {
      const v = h.map(rankValue);
      expect(v).toEqual(v.slice().sort((a, b) => a - b));
    }
    expect(m.manifest.shared).toBe(false);
    const text = JSON.stringify(await m.view(0));
    for (const c of m.state.hands[1]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('allows a card at least as high, or the lowest', async () => {
    const m = await at(['8S 9S TS JS', '3H 5C 8H KD', '2S 4S 6S 7S']);
    await m.move(['play', '8S']);
    expect(legal(m.state.hands[1], m.state.trick)).toEqual(['3H', '8H', 'KD']);
    expect(await m.refused(['play', '5C'])).toMatch(/lowest/);
    await m.move(['play', 'KD']);
    expect(await m.refused(['play', '4S'])).toMatch(/K/);
    await m.move(['play', '2S']);
    expect(m.state.done.at(-1)!.winner).toBe(1);
    expect(m.turn).toEqual([1]);
  });

  it('gives a tie to the later card', async () => {
    const m = await at(['8S 9S', '3H 8H']);
    await m.move(['play', '8S']);
    await m.move(['play', '8H']);
    expect(m.turn).toEqual([1]);
  });

  it('refuses bad moves', async () => {
    const m = await at(['8S 9S', '3H 8H']);
    expect(await m.refused(['play', '3H'])).toMatch(/hand/);
    expect(await m.refused(['play', 7])).toMatch(/hand/);
    expect(await m.refused(['play', '3H'], 1)).toMatch(/turn/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('turns over the last cards and charges the winner', async () => {
    const m = await at(['4S', 'QH', '9C']);
    await m.move(['play', '4S']);
    expect(m.state.scores).toEqual([0, 12, 0]);
    expect(m.state.history).toEqual([{ seat: 1, card: 'QH', change: [0, 12, 0] }]);
    expect(m.turn).toEqual([0, 1, 2]);
    expect(await m.refused(['play', '4S'])).toMatch(/over/);
    for (const s of [2, 0, 1]) await m.move(['next'], s);
    expect(m.state.round).toBe(1);
    expect(m.state.hands[0]).toHaveLength(7);
    expect(m.turn).toEqual([1]);
  });

  it('rewards a matching card down to zero', async () => {
    const m = await at(['9S', '9H', '9C'], true);
    m.state.scores = [5, 20, 0];
    await m.move(['play', '9S']);
    expect(m.state.scores).toEqual([0, 11, 9]);
  });

  it('ends with the fewest points', async () => {
    const m = await at(['9S', '3H', '4C']);
    m.state.round = 4;
    m.state.scores = [0, 12, 10];
    await m.move(['play', '9S']);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);

    const d = await at(['9S', '3H']);
    d.state.round = 4;
    d.state.scores = [0, 9];
    await d.move(['play', '9S']);
    expect(d.result).toEqual({ winners: [] });
  });

  it('finishes a short match', async () => {
    const m = await play(game, { settings: { length: 'three' } });
    while (!m.result) {
      if (m.state.over) {
        await m.move(['next'], 0);
        await m.move(['next'], 1);
      } else {
        const s = toPlay(m.state);
        await m.move(['play', legal(m.state.hands[s], m.state.trick)[0]]);
      }
    }
    expect(m.state.history).toHaveLength(3);
  });

  it('keeps the lower card for the end', async () => {
    const m = await at(['8S 9S', '3H KD']);
    await m.move(['play', '9S']);
    expect(await m.bot(1, 'hard')).toEqual(['play', 'KD']);
  });
});
