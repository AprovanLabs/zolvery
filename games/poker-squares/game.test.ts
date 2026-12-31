import { describe, expect, it } from 'vitest';
import { parseCards } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { HANDS, handOf, total } from './rules';

const hand = (t: string) => HANDS[handOf(parseCards(t))].name;

describe('poker squares', () => {
  it('names every poker hand', () => {
    expect(hand('2C 5D 9H JS KC')).toBe('Nothing');
    expect(hand('2C 2D 9H JS KC')).toBe('Pair');
    expect(hand('2C 2D 9H 9S KC')).toBe('Two pair');
    expect(hand('2C 2D 2H JS KC')).toBe('Three of a kind');
    expect(hand('5C 6D 7H 8S 9C')).toBe('Straight');
    expect(hand('AC 2D 3H 4S 5C')).toBe('Straight');
    expect(hand('TC JD QH KS AC')).toBe('Straight');
    expect(hand('QC KD AH 2S 3C')).toBe('Nothing');
    expect(hand('2H 6H 7H 8H KH')).toBe('Flush');
    expect(hand('2C 2D 2H KS KC')).toBe('Full house');
    expect(hand('2C 2D 2H 2S KC')).toBe('Four of a kind');
    expect(hand('5S 6S 7S 8S 9S')).toBe('Straight flush');
    expect(hand('AS 2S 3S 4S 5S')).toBe('Straight flush');
    expect(hand('TS JS QS KS AS')).toBe('Royal flush');
  });

  it('counts sets before a line is full', () => {
    expect(hand('')).toBe('Nothing');
    expect(hand('9C 9D')).toBe('Pair');
    expect(hand('5S 6S 7S')).toBe('Nothing');
  });

  it('places cards one at a time and hides the deck', async () => {
    const m = await play(game, { daily: false });
    const v = await m.view(0);
    expect(v.card).toBe(m.state.deck[0]);
    expect('deck' in v).toBe(false);
    await m.move(['place', 12]);
    expect(m.state.grid[12]).toBe(v.card);
    expect(await m.refused(['place', 12])).toMatch(/taken/);
    expect(await m.refused(['place', 25])).toMatch(/square/);
    await m.move(['undo']);
    expect((await m.view(0)).card).toBe(v.card);
  });

  it('keeps daily placements and ranks the total', async () => {
    const m = await play(game, { daily: true });
    await m.move(['place', 0]);
    expect(await m.refused(['undo'])).toMatch(/stay put/);
    await m.autoplay();
    const n = total(m.state.grid);
    expect(m.result?.label).toBe(`Scored ${n} points`);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: n }]);
  });
});
