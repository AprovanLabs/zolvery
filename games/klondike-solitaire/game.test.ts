import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import {
  built,
  distinctDays,
  forDay,
  HOME,
  STOCK,
  type State,
  type Step,
  seeded,
  WASTE,
} from './rules';

/** `c('5h')` is the five of hearts. */
const c = (t: string) => 'cdsh'.indexOf(t[1]) * 13 + 'A23456789TJQK'.indexOf(t[0]);
const cs = (t: string) => (t ? t.split(' ').map(c) : []);
const go = (from: number, to: number, n = 1): ['play', Step] => ['play', [from, to, n]];

async function at(o: Partial<State>, daily = false) {
  const m = await play(game, { daily });
  Object.assign(m.state, {
    cols: [[], [], [], [], [], [], []],
    down: [0, 0, 0, 0, 0, 0, 0],
    home: [0, 0, 0, 0],
    stock: [],
    waste: [],
    ...o,
  });
  return m;
}
const cols = (...l: string[]) => [0, 1, 2, 3, 4, 5, 6].map((i) => cs(l[i] ?? ''));

describe('klondike solitaire', () => {
  it('deals seven columns and hides face-down cards', async () => {
    const m = await play(game, { daily: false });
    expect(m.state.cols.map((x) => x.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(new Set([...m.state.cols.flat(), ...m.state.stock]).size).toBe(52);
    const v = await m.view(0);
    expect(v.stock).toBe(24);
    expect(v.cols[6].slice(0, 6)).toEqual([-1, -1, -1, -1, -1, -1]);
    expect(v.cols[6][6]).toBe(m.state.cols[6][6]);
    expect('deal' in v).toBe(false);
  });

  it('rotates through stored deals', () => {
    expect(seeded('abc')).toEqual(seeded('abc'));
    expect(new Set(seeded(puzzles.get('hard', 0))).size).toBe(52);
    expect(distinctDays(puzzles)).toBeGreaterThan(365);
    expect(forDay(puzzles, '2027-01-04')).not.toBe(forDay(puzzles, '2027-01-05'));
  });

  it('draws through the stock and turns it over', async () => {
    const m = await at({ stock: cs('2c 9h') });
    await m.move(['draw']);
    expect(m.state.waste).toEqual(cs('9h'));
    await m.move(['draw']);
    await m.move(['draw']);
    expect(m.state.stock).toEqual(cs('2c 9h'));
    await m.move(['undo']);
    expect(m.state.waste).toEqual(cs('9h 2c'));
    await m.move(['undo']);
    expect(m.state.stock).toEqual(cs('2c'));
  });

  it('builds down in alternating colors and turns up what was hidden', async () => {
    const m = await at({ cols: cols('9c 6h 5s', '7c', '7d'), down: [1, 0, 0, 0, 0, 0, 0] });
    expect(await m.refused(go(0, 2, 2))).toMatch(/alternating/);
    expect(await m.refused(go(0, 3, 2))).toMatch(/king/);
    expect(await m.refused(go(0, 1, 3))).toMatch(/can't move/);
    await m.move(go(0, 1, 2));
    expect(m.state.cols[1]).toEqual(cs('7c 6h 5s'));
    expect(m.state.down[0]).toBe(0);
    await m.move(['undo']);
    expect(m.state.cols[0]).toEqual(cs('9c 6h 5s'));
    expect(m.state.down[0]).toBe(1);
  });

  it('moves kings to empty columns and cards to and from foundations', async () => {
    const m = await at({ cols: cols('3c Kh', 'Ac'), down: [1, 0, 0, 0, 0, 0, 0] });
    await m.move(go(0, 2));
    expect(await m.refused(go(1, HOME + 1))).toMatch(/ace/);
    await m.move(go(1, HOME));
    expect(built(m.state)).toBe(1);
    m.state.cols[3] = cs('2d');
    await m.move(go(HOME, 3));
    expect(m.state.cols[3]).toEqual(cs('2d Ac'));
    await m.move(['undo']);
    expect(built(m.state)).toBe(1);
  });

  it('refuses bad moves', async () => {
    const m = await play(game, { daily: false });
    expect(await m.refused(['play', null])).toMatch(/can't go/);
    expect(await m.refused(go(0, 40))).toMatch(/can't go/);
    expect(await m.refused(go(WASTE, 0))).toMatch(/can't move/);
    expect(await m.refused(['undo'])).toMatch(/undo/);
    expect(await m.refused(['complete'])).toMatch(/home/);
  });

  it('starts the same deal over', async () => {
    const m = await play(game, { daily: false });
    const before = m.state.stock.slice();
    await m.move(['draw']);
    await m.move(['restart']);
    expect(m.state.stock).toEqual(before);
  });

  it('finishes by itself once every card is up', async () => {
    const m = await at({ home: [12, 12, 13, 13], cols: cols('Kc'), stock: cs('Kd') }, true);
    expect((await m.view(0)).ready).toBe(true);
    await m.move(['complete']);
    expect(m.result).toEqual({ winners: [0], label: 'Won in 2 moves' });
    expect(await m.entries()).toHaveLength(1);
  });

  it('leads through an easy deal with hints', async () => {
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    await m.move(['hint']);
    expect(m.state.plan.length).toBeGreaterThan(10);
    const n = m.state.plan.length;
    for (let i = 0; i < 8; i++) {
      if (!m.state.hint) await m.move(['hint']);
      const h = m.state.hint!;
      await m.move(h[0] === STOCK ? ['draw'] : ['play', h]);
    }
    expect(m.state.plan.length).toBeGreaterThan(0);
    expect(m.state.plan.length).toBeLessThan(n);
  });

  it('gives hints and notices a dead end', async () => {
    const m = await at({ cols: cols('9c 6h', '7c'), down: [1, 0, 0, 0, 0, 0, 0] });
    await m.move(['hint']);
    expect(m.state.hint).toEqual([0, 1, 1]);
    expect(m.state.hints).toBe(1);
    await m.move(go(0, 1));
    expect((await m.view(0)).stuck).toBe(true);
    expect(await m.bot()).toEqual(['quit']);
    await m.move(['quit']);
    expect(m.result).toEqual({ winners: [], label: 'Built 0 of 52 cards' });
  });
});
