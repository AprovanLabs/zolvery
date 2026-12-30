import { describe, expect, it } from 'vitest';
import { parseCards, rankValue, suitOf } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { left, ORDER, points, totals, worth } from './rules';

async function at(cards: string) {
  const m = await play(game);
  m.state.ring = parseCards(cards);
  return m;
}

describe('sidegift', () => {
  it('deals four cards of each suit', async () => {
    const m = await play(game);
    const { ring } = m.state;
    expect(new Set(ring).size).toBe(16);
    for (const s of ORDER) expect(ring.filter((c) => suitOf(c) === s)).toHaveLength(4);
    expect(ring.every((c) => rankValue(c) >= 2 && rankValue(c) <= 10)).toBe(true);
    expect(m.manifest.shared).toBe(true);
  });

  it('gives the next card clockwise to the opponent', async () => {
    const m = await at('2S 3H 4C 5D 6S 7H');
    await m.move(['take', '3H']);
    expect(totals(m.state)).toEqual([
      [0, 3, 0, 0],
      [0, 0, 4, 0],
    ]);
    expect(m.turn).toEqual([1]);
    // Skips the gap.
    await m.move(['take', '2S']);
    expect(m.state.picks[1]).toEqual({ seat: 1, at: 0, gift: 3 });
    // Wraps around.
    await m.move(['take', '7H']);
    expect(m.state.before?.picks[2]).toEqual({ seat: 0, at: 5, gift: 4 });
  });

  it('scores nothing for a suit over 15', () => {
    expect(worth(15)).toBe(15);
    expect(worth(16)).toBe(0);
    expect(points([15, 16, 0, 4])).toBe(19);
  });

  it('refuses bad moves', async () => {
    const m = await at('2S 3H 4C 5D');
    expect(await m.refused(['take', '9S'])).toMatch(/ring/);
    expect(await m.refused(['take', 3])).toMatch(/ring/);
    expect(await m.refused(['take', '2S'], 1)).toMatch(/turn/);
    await m.move(['take', '2S']);
    expect(await m.refused(['take', '3H'])).toMatch(/ring/);
  });

  it('plays two rounds with alternating starts', async () => {
    const m = await at('9S 3H');
    await m.move(['take', '9S']);
    expect(m.result).toBeNull();
    expect(m.state.banked).toEqual([[9, 3]]);
    expect(m.state.round).toBe(1);
    expect(left(m.state)).toHaveLength(16);
    expect(m.turn).toEqual([1]);
    m.state.ring = parseCards('5C 4D');
    await m.move(['take', '5C']);
    expect(m.state.banked).toEqual([
      [9, 3],
      [4, 5],
    ]);
    expect(m.result).toEqual({ winners: [0] });
    expect(await m.entries()).toMatchObject([{ board: 'wins', seat: 0, value: 1 }]);
  });

  it('draws on equal totals', async () => {
    const m = await at('6S 4H');
    m.state.round = 1;
    m.state.banked = [[10, 12]];
    await m.move(['take', '6S']);
    expect(m.result).toEqual({ winners: [] });
  });

  it('finishes at every strength', async () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const m = await play(game, { seats: [level, 'easy'] });
      await m.autoplay(level);
      expect(m.state.banked).toHaveLength(2);
    }
  });

  it('busts the opponent when it can', async () => {
    // Seat 1 holds 10 in hearts after the first pick.
    const m = await at('2S TH 3C 9H 4D 5D');
    await m.move(['take', '2S']);
    await m.move(['take', '4D']);
    expect(await m.bot(0, 'hard')).toEqual(['take', '3C']);
  });
});
