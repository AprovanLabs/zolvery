import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import { COVERS, distinctDays, GONE, HIDDEN, near, playable, start, tally } from './rules';

const c = (t: string) => 'A23456789TJQK'.indexOf(t);

async function at(cards: Record<number, string>, top: string, stock: string, daily = false) {
  const m = await play(game, { daily });
  const s = start(Array(52).fill(0), null, daily);
  s.cards = s.cards.map((_, i) => (cards[i] ? c(cards[i]) : GONE));
  s.waste = [c(top)];
  s.stock = [...stock].map(c);
  Object.assign(m.state, s);
  return m;
}

describe('three peaks', () => {
  it('lays out 28 cards with only the bottom row showing', async () => {
    const m = await play(game, { daily: false });
    expect(COVERS.slice(0, 18).every((x) => x.length === 2)).toBe(true);
    expect(COVERS[0]).toEqual([3, 4]);
    const v = await m.view(0);
    expect(v.stock).toBe(23);
    expect(v.cards.slice(0, 18).every((x) => x === HIDDEN)).toBe(true);
    expect(playable(v).length).toBeGreaterThan(0);
    expect(distinctDays(puzzles)).toBeGreaterThan(365);
  });

  it('wraps between kings and aces', () => {
    expect(near(c('A'), c('K'))).toBe(true);
    expect(near(c('5'), c('7'))).toBe(false);
  });

  it('scores longer runs higher and pays for peaks', () => {
    expect(tally([20, 21, 22], 5).score).toBe(6);
    expect(tally([20, -1, 21], 5).score).toBe(2);
    expect(tally([0], 5).score).toBe(11);
    expect(tally([...Array(28).keys()], 3).bonus).toBe(6);
  });

  it('uncovers cards and undoes in practice', async () => {
    const m = await at({ 9: '8', 18: '6', 19: '7', 27: 'K' }, '5', '2');
    expect(await m.refused(['play', 9])).toMatch(/covered/);
    expect(await m.refused(['play', 27])).toMatch(/needs 4 or 6/);
    expect(await m.refused(['play', 99])).toMatch(/Pick/);
    await m.move(['play', 18]);
    await m.move(['play', 19]);
    expect((await m.view(0)).cards[9]).toBe(c('8'));
    await m.move(['draw']);
    expect(await m.refused(['draw'])).toMatch(/empty/);
    await m.move(['undo']);
    await m.move(['undo']);
    expect(m.state.cards[19]).toBe(c('7'));
    expect(m.state.stock).toEqual([c('2')]);
  });

  it('keeps revealed cards revealed in the daily deal', async () => {
    const m = await at({ 9: '8', 18: '6', 19: '7', 27: 'K' }, '5', '2', true);
    await m.move(['play', 18]);
    await m.move(['undo']);
    await m.move(['play', 18]);
    await m.move(['play', 19]);
    expect(await m.refused(['undo'])).toMatch(/new card/);
  });

  it('ends when out of moves', async () => {
    const m = await at({ 9: 'K', 18: '6', 19: 'K' }, '5', '', true);
    await m.move(['play', 18]);
    await m.move(['finish']);
    expect(m.result).toEqual({ winners: [], label: '1 point, 1 of 28 cards cleared' });
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 1 }]);

    const d = await at({ 27: 'K' }, '5', '2', true);
    await d.move(['draw']);
    expect(d.result?.winners).toEqual([]);
  });

  it('wins when the last card goes', async () => {
    const m = await at({ 0: '6' }, '5', '22');
    m.state.steps = Array.from({ length: 27 }, (_, i) => 27 - i);
    await m.move(['play', 0]);
    expect(m.result?.winners).toEqual([0]);
  });
});
