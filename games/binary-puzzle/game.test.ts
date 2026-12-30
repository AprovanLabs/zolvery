import { describe, expect, it } from 'vitest';
import type { SheetFill, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { faults, find, legal, read, spell, vary } from './binary';
import { game } from './game';
import { BANK } from './puzzles';

const PUZZLE = BANK.get('easy', 0);
const PAIR = read(PUZZLE);
const SOLUTION = find(PAIR).list[0];
const OPEN = PAIR.given.flatMap((v, i) => (v ? [] : [i]));
const LEVELS: [Strength, number][] = [
  ['easy', 6],
  ['medium', 8],
  ['hard', 10],
];
const cells = (text: string, n = 6) => [...text.padEnd(n * n, '.')].map((c) => '.ab'.indexOf(c));

describe('binary puzzle', () => {
  it.each(LEVELS)('has one solution for sampled %s puzzles', (level, size) => {
    expect(BANK.count(level)).toBeGreaterThanOrEqual(200);
    for (let i = 0; i < BANK.count(level); i += 97) {
      const p = read(BANK.get(level, i));
      expect(p.size).toBe(size);
      const found = find(p);
      expect(found).toMatchObject({ found: 1, cut: false });
      expect(faults(size, found.list[0]).why).toBe('');
    }
  });

  it('lists every legal line', () => {
    expect(legal(4)).toHaveLength(6);
    expect(legal(6)).toHaveLength(14);
  });

  it('spots broken rules', () => {
    expect(faults(6, cells('aaa')).why).toMatch(/two alike/);
    expect(faults(6, cells('aabaab')).why).toMatch(/3 of each/);
    expect(faults(4, cells('aabbaabb', 4)).why).toMatch(/No two rows/);
    expect(faults(4, cells('aa..bb..aa..bb..', 4)).why).toMatch(/No two columns/);
  });

  it('varies a puzzle without changing its difficulty', () => {
    const other = vary(PUZZLE, 6, true);
    expect(spell(read(other))).toBe(other);
    expect(find(read(other)).found).toBe(1);
  });

  it('rejects broken and ambiguous puzzles', async () => {
    await expect(play(game, { content: 'ab/ba' })).rejects.toThrow(/rows/);
    await expect(play(game, { content: 'a.../..../..../....' })).rejects.toThrow(/exactly one/);
  });

  it('keeps fixed cells and hides the answer', async () => {
    const m = await play(game, { content: PUZZLE });
    expect(await m.view(0)).not.toHaveProperty('solution');
    const fixed = PAIR.given.findIndex((v) => v > 0);
    expect(await m.refused(['fill', [[fixed, 0]]])).toMatch(/part of the puzzle/);
    await m.move(['fill', OPEN.map((i): SheetFill => [i, SOLUTION[i]])]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('fixes mistakes and gives hints', async () => {
    const m = await play(game, { content: PUZZLE });
    await m.move(['fill', [[OPEN[0], 3 - SOLUTION[OPEN[0]]]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([OPEN[0]]);
    await m.move(['hint']);
    expect(m.state.cells[OPEN[0]]).toBe(SOLUTION[OPEN[0]]);
    await m.move(['hint']);
    expect(m.state.cells.filter((v) => !v)).toHaveLength(OPEN.length - 2);
  });

  it('plays the daily puzzle and practice', async () => {
    const a = await play(game);
    expect(a.state.size).toBe(8);
    expect((await play(game)).state.given).toEqual(a.state.given);
    const b = await play(game, { daily: false, settings: { level: 'hard' } });
    await b.autoplay();
    expect(b.result?.label).toBe('Solved hard Binary Puzzle');
  });
});
