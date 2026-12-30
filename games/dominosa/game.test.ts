import { describe, expect, it } from 'vitest';
import type { SheetFill, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { count, facing, find, read, spell, stranded, tally, toward, vary, write } from './dominoes';
import { game } from './game';
import { BANK } from './puzzles';

const PUZZLE = BANK.get('easy', 0);
const T = read(PUZZLE);
const SOLUTION = find(T).list[0];
const ALL = SOLUTION.map((d, i): SheetFill => [i, d]);
/** A direction from cell 0 that is wrong. */
const OFF = SOLUTION[0] === 2 ? 3 : 2;
const LEVELS: [Strength, number][] = [
  ['easy', 3],
  ['medium', 4],
  ['hard', 6],
];

describe('dominosa', () => {
  it.each(LEVELS)('has one solution for sampled %s puzzles', (level, top) => {
    expect(BANK.count(level)).toBeGreaterThanOrEqual(200);
    for (let i = 0; i < BANK.count(level); i += 97) {
      const t = read(BANK.get(level, i));
      expect(t.top).toBe(top);
      const found = find(t);
      expect(found).toMatchObject({ found: 1, cut: false });
      expect(tally(t, found.list[0]).size).toBe(count(top));
    }
  });

  it('varies a puzzle without changing it', () => {
    const other = vary(PUZZLE, 3, [3, 1, 0, 2]);
    expect(spell(read(other))).toBe(other);
    expect(find(read(other)).found).toBe(1);
  });

  it('rejects broken sets', async () => {
    await expect(play(game, { content: '12/34' })).rejects.toThrow(/domino set/);
    expect(() => read('11111/11111/22222/33333')).toThrow(/domino set/);
    // Every number appears often enough, but the set can't be laid out.
    expect(find(read('00000/11111/22222/33333')).found).toBe(0);
  });

  it('lays and lifts whole dominoes', () => {
    const c = Array<number>(20).fill(0);
    expect(facing(T, 0, 1)).toBe(2);
    expect(facing(T, 4, 5)).toBe(0);
    write(c, 0, 1, T);
    expect(c[0]).toBe(0);
    write(c, 0, 2, T);
    expect(c.slice(0, 2)).toEqual([2, 4]);
    write(c, 1, 3, T);
    expect([c[0], c[1], c[6]]).toEqual([0, 3, 1]);
    write(c, 6, 0, T);
    expect(c.some(Boolean)).toBe(false);
  });

  it('finds a number shut in', () => {
    const c = Array<number>(20).fill(0);
    write(c, 1, 2, T);
    write(c, 5, 2, T);
    expect(stranded(T, c)).toBe(0);
  });

  it('wins once every domino is in place', async () => {
    const m = await play(game, { content: PUZZLE });
    expect(await m.view(0)).not.toHaveProperty('solution');
    expect(await m.refused(['fill', [[0, 5]]])).toMatch(/can't go/);
    await m.move(['fill', ALL]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('flags and fixes a misplaced domino', async () => {
    const m = await play(game, { content: PUZZLE });
    await m.move(['fill', [[0, OFF]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([0, toward(T, 0, OFF)]);
    await m.move(['hint']);
    expect(m.state.cells[0]).toBe(SOLUTION[0]);
    await m.move(['hint']);
    expect(tally(T, m.state.cells).size).toBe(2);
    await m.move(['fill', [[0, OFF]]]);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 3 hints');
  });

  it('plays the daily puzzle and practice', async () => {
    const a = await play(game);
    expect(a.state.top).toBe(4);
    expect((await play(game)).state.pips).toEqual(a.state.pips);
    const b = await play(game, { daily: false, settings: { level: 'hard' } });
    await b.autoplay();
    expect(b.result?.label).toBe('Solved hard Dominosa');
  });
});
