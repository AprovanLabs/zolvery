import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import { COVERS, DRAW, distinctDays, GONE, pairs, STOCK, type State, UNDER, WASTE } from './rules';

const c = (t: string) => 'A23456789TJQK'.indexOf(t);
const cs = (t: string) => [...t].map(c);

async function at(cards: Record<number, string>, o: Partial<State> = {}, daily = false) {
  const m = await play(game, { daily });
  Object.assign(m.state, {
    cards: m.state.cards.map((_, i) => (cards[i] ? c(cards[i]) : GONE)),
    stock: [],
    waste: [],
    passes: 0,
    plan: '',
    ...o,
  });
  return m;
}

describe('pyramid solitaire', () => {
  it('lays out 28 cards and hides the rest of the stock', async () => {
    const m = await play(game, { daily: false });
    expect(COVERS[0]).toEqual([1, 2]);
    expect(COVERS[27]).toEqual([]);
    expect(UNDER[22]).toEqual([15, 16]);
    expect(new Set([...m.state.cards, ...m.state.stock]).size).toBe(52);
    const v = await m.view(0);
    expect(v.stock).toHaveLength(1);
    expect(v.spare).toBe(23);
    expect('plan' in v).toBe(false);
    expect(distinctDays(puzzles)).toBeGreaterThan(365);
  });

  it('pairs cards that add up to 13 and takes kings alone', async () => {
    expect(pairs(c('A'), c('Q'))).toBe(true);
    expect(pairs(c('J'), c('2'))).toBe(true);
    const m = await at({ 15: 'K', 21: '6', 22: '7', 27: '9' }, { stock: cs('4') });
    expect(await m.refused(['play', [15]])).toMatch(/covered/);
    expect(await m.refused(['play', [21]])).toMatch(/king/);
    expect(await m.refused(['play', [21, 27]])).toMatch(/make 15/);
    expect(await m.refused(['play', [21, 21]])).toMatch(/different/);
    expect(await m.refused(['play', [40]])).toMatch(/Pick/);
    expect(await m.refused(['play', [21, WASTE]])).toMatch(/empty/);
    await m.move(['play', [22, 21]]);
    await m.move(['play', [15]]);
    expect(m.state.cards[15]).toBe(GONE);
    await m.move(['undo']);
    await m.move(['undo']);
    expect([m.state.cards[21], m.state.cards[22]]).toEqual(cs('67'));
  });

  it('draws, pairs the stock with the waste, and turns the waste over', async () => {
    const m = await at({ 0: '5' }, { stock: cs('2T3'), passes: 1 });
    await m.move(['draw']);
    await m.move(['play', [STOCK, WASTE]]);
    expect(m.state.stock).toEqual(cs('2'));
    await m.move(['undo']);
    expect(m.state.waste).toEqual(cs('3'));
    await m.move(['draw']);
    await m.move(['draw']);
    await m.move(['draw']);
    expect(m.state.stock).toEqual(cs('2T3'));
    expect(m.state.passes).toBe(0);
    await m.move(['undo']);
    expect(m.state.waste).toEqual(cs('3T2'));
    await m.move(['draw']);
    for (let i = 0; i < 3; i++) await m.move(['draw']);
    expect(await m.refused(['draw'])).toMatch(/No passes/);
  });

  it('leads through a deal with hints', async () => {
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    for (let i = 0; i < 150 && !m.result; i++) {
      if (!m.state.hint) await m.move(['hint']);
      const h = m.state.hint!;
      await m.move(h[0] === DRAW ? ['draw'] : ['play', h]);
    }
    expect(m.result?.winners).toEqual([0]);
  });

  it('starts over and notices a dead end', async () => {
    const m = await play(game, { daily: false });
    const before = m.state.stock.slice();
    expect(await m.refused(['undo'])).toMatch(/undo/);
    await m.move(['draw']);
    await m.move(['restart']);
    expect(m.state.stock).toEqual(before);

    const d = await at({ 0: '5', 27: 'K' }, { stock: cs('2') });
    await d.move(['hint']);
    expect(d.state.hint).toEqual([27]);
    await d.move(['play', [27]]);
    expect((await d.view(0)).stuck).toBe(true);
    expect(await d.bot()).toEqual(['quit']);
    await d.move(['quit']);
    expect(d.result).toEqual({ winners: [], label: 'Cleared 27 of 28 cards' });
  });

  it('wins when the last card goes', async () => {
    const m = await at({ 0: '8' }, { waste: cs('5') }, true);
    await m.move(['play', [0, WASTE]]);
    expect(m.result).toEqual({ winners: [0], label: 'Pyramid cleared' });
    expect(await m.entries()).toHaveLength(1);
  });
});
