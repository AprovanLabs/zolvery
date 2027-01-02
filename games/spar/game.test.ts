import { describe, expect, it } from 'vitest';
import { type PlayingCard, parseCards, rankValue } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { legal, PACK, toPlay } from './rules';

/** A match with the given hands, as far along as their length says. */
async function at(hands: string[]) {
  const m = await play(game, { seats: hands.length });
  m.state.hands = hands.map(parseCards);
  m.state.done = Array.from({ length: 5 - m.state.hands[0].length }, () => ({
    plays: hands.map((_, seat) => ({ seat, card: '8C' as PlayingCard })),
    winner: 0,
  }));
  return m;
}

describe('spar', () => {
  it('deals five cards from a deck without the ace of spades', async () => {
    expect(PACK).toHaveLength(35);
    expect(PACK).not.toContain('AS');
    const m = await play(game, { seats: 7 });
    const all = m.state.hands.flat();
    expect(new Set(all).size).toBe(35);
    expect(Math.min(...all.map(rankValue))).toBe(6);
    expect(m.manifest.shared).toBe(false);
    const text = JSON.stringify(await m.view(0));
    for (const c of m.state.hands[1]) expect(text).not.toContain(`"${c}"`);
    expect((await m.view(null)).cards).toEqual([]);
  });

  it('makes players follow suit and scores nothing early', async () => {
    const m = await at(['8S 9S TS', 'JS 6H 7H', 'AH 6D 7D']);
    await m.move(['play', '8S']);
    expect(await m.refused(['play', '6H'])).toMatch(/spades/);
    await m.move(['play', 'JS']);
    await m.move(['play', 'AH']);
    expect(m.turn).toEqual([1]);
    expect(m.state.scores).toEqual([0, 0, 0]);
  });

  it('refuses bad moves', async () => {
    const m = await at(['8S 9S', 'JS 6H']);
    expect(await m.refused(['play', 'JS'])).toMatch(/hand/);
    expect(await m.refused(['play', 7])).toMatch(/hand/);
    expect(await m.refused(['play', 'JS'], 1)).toMatch(/turn/);
    expect(await m.refused(['next'])).toMatch(/Finish/);
  });

  it('pays more for winning the last trick with a six or seven', async () => {
    const six = await at(['6S', 'AH']);
    await six.move(['play', '6S']);
    expect(six.state.history).toEqual([{ seat: 0, card: '6S', points: 3 }]);
    const seven = await at(['6S', '7S']);
    await seven.move(['play', '6S']);
    expect(seven.state.scores).toEqual([0, 2]);
    const eight = await at(['8S', '7S']);
    await eight.move(['play', '8S']);
    expect(eight.state.scores).toEqual([1, 0]);
  });

  it('lets the seat after the winner lead next', async () => {
    const m = await at(['8S', '9S', '6H']);
    await m.move(['play', '8S']);
    expect(m.turn).toEqual([0, 1, 2]);
    expect(await m.refused(['play', '8S'])).toMatch(/over/);
    for (const s of [0, 1, 2]) await m.move(['next'], s);
    expect(m.state.hand).toBe(1);
    expect(m.turn).toEqual([2]);
  });

  it('ends at the target', async () => {
    const m = await at(['6S', 'AH']);
    m.state.scores = [3, 4];
    await m.move(['play', '6S']);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);

    const n = await play(game, { settings: { goal: 'three' } });
    while (!n.result) {
      if (n.state.over) {
        await n.move(['next'], 0);
        await n.move(['next'], 1);
      } else {
        const s = toPlay(n.state);
        await n.move(['play', legal(n.state.hands[s], n.state.trick)[0]]);
      }
    }
    expect(Math.max(...n.state.scores)).toBeGreaterThanOrEqual(3);
  });

  it('takes the lead to cash in a six', async () => {
    const m = await at(['8H 9D', '6H KH']);
    await m.move(['play', '8H']);
    expect(await m.bot(1, 'hard')).toEqual(['play', 'KH']);
  });
});
