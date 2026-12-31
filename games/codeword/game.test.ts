import { describe, expect, it } from 'vitest';
import { puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { encode, letterOf, numberOf, recall, slotsOf } from './code';
import { game } from './game';
import bank from './puzzles.txt';

// TREE and PIER across, TOP and EAR down.
const TEXT = 'trEe/o..a/pier';

const fills = (s: { solution: number[]; fixed?: number[] }) =>
  s.solution.flatMap((v, i): SheetFill[] => (s.fixed?.includes(i) ? [] : [[i, v]]));

describe('codeword', () => {
  it('keeps months of distinct grids', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(800);
    const puzzles = puzzleBank(bank);
    const grades: [Strength, number, number][] = [
      ['easy', 7, 4],
      ['medium', 8, 3],
      ['hard', 9, 2],
    ];
    for (const [level, size, starters] of grades) {
      for (let i = 0; i < puzzles.count(level); i += 50) {
        const { puzzle, solution, given } = encode(puzzles.get(level, i));
        expect(puzzle.cols).toBe(size);
        expect(given.filter(Boolean)).toHaveLength(starters);
        expect(recall(bank, puzzle)).toEqual(solution);
      }
    }
  });

  it('gives each letter one number', () => {
    const { puzzle, solution, given } = encode(TEXT);
    const back = puzzle.code.map((n) => (n ? letterOf(solution[n - 1]) : '.')).join('');
    expect(back).toBe('treeo..apier');
    expect(puzzle.code[2]).toBe(puzzle.code[3]);
    expect(given.filter(Boolean)).toEqual([numberOf('e')]);
    expect(slotsOf(puzzle)).toHaveLength(4);
  });

  it('refuses bad grids', () => {
    expect(() => encode('ab/cd')).toThrow(/3 to 10/);
    expect(() => encode('cat/a./top')).toThrow(/equal length/);
    expect(() => encode('cat/o../...')).toThrow(/three letters/);
    expect(() => encode('cat../....x/dog..')).toThrow(/part of a word/);
    expect(() => encode('cat/.../cat')).toThrow(/once/);
  });

  it('shares one daily grid and hides the answer', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.code).toEqual(b.state.code);
    expect(c.state.code).not.toEqual(a.state.code);
    expect(Object.keys(await a.view(0)).sort()).toEqual([
      'cells',
      'code',
      'cols',
      'fixed',
      'hints',
      'level',
      'rows',
      'wrong',
    ]);
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.cols).toBe(9);
  });

  it('moves a reused letter and keeps given ones', async () => {
    const m = await play(game, { content: TEXT });
    const { solution, fixed = [] } = m.state;
    const [[i, v], [j]] = fills(m.state);
    await m.refused(['fill', [[fixed[0], v]]]);
    await m.move(['fill', [[i, v]]]);
    await m.move(['fill', [[j, v]]]);
    expect(m.state.cells[i]).toBe(0);
    await m.move(['fill', [[i, solution[fixed[0]]]]]);
    expect(m.state.cells[fixed[0]]).toBe(solution[fixed[0]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([j]);
    await m.move(['hint']);
    expect(m.state.cells[j]).toBe(solution[j]);
  });

  it('ranks a solve and lets a bot finish', async () => {
    const m = await play(game, { content: TEXT, daily: true });
    await m.move(['fill', fills(m.state)]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    const b = await play(game, { daily: false, settings: { level: 'hard' } });
    await b.autoplay();
    expect(b.result?.winners).toEqual([0]);
  });
});
