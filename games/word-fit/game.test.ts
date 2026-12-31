import { describe, expect, it } from 'vitest';
import type { SheetFill } from 'zolvery';
import { play } from 'zolvery/test';
import { clashes, fits, letters, parse, solve } from './fit';
import { game, puzzles } from './game';

// CART across, COW down, WEBS across, BED down.
const GRID = 'cart: cart./o..../webs./..e../..d..';
const fills = (s: { solution: number[]; fixed?: number[] }) =>
  s.solution.flatMap((v, i): SheetFill[] => (s.fixed?.includes(i) ? [] : [[i, v]]));

describe('word fit', () => {
  it('keeps a bank of grids with one solution', () => {
    expect(puzzles.count('medium')).toBe(400);
    for (const [level, n] of [
      ['easy', 7],
      ['medium', 10],
      ['hard', 13],
    ] as const) {
      for (let i = 0; i < 200; i += 70) {
        const p = parse(puzzles.get(level, i));
        expect(p.slots).toHaveLength(n);
        expect(p.given.filter(Boolean)).toHaveLength(1);
        expect(solve(p.puzzle, p.given)).toEqual(p.solution);
      }
    }
  });

  it('reads grids and finds clashes', () => {
    const { puzzle, slots, solution, given } = parse(GRID);
    expect(puzzle.words).toEqual(['bed', 'cow', 'cart', 'webs']);
    expect(given).toEqual([3, 0, 0, 0]);
    expect(solve(puzzle, given)).toEqual(solution);
    expect(fits(puzzle, slots, given, 1, 2)).toBe(true);
    expect(fits(puzzle, slots, given, 1, 1)).toBe(false);
    const off = [3, 1, 4, 0];
    expect([...clashes(puzzle, slots, off)]).toEqual([0, 10]);
    expect(letters(puzzle, slots, off, 1)[0]).toBe('b');
  });

  it('refuses bad grids', () => {
    expect(() => parse('ab/cd')).toThrow(/3 to 12/);
    expect(() => parse('abc/def/g')).toThrow(/equal length/);
    expect(() => parse('abc/d.e/...')).toThrow(/three letters/);
    expect(() => parse('cat../...../...../.....')).toThrow(/3 to 20/);
    expect(() => parse('cat./a.o./ten./...z')).toThrow(/part of a word/);
    expect(() => parse(`dog: ${GRID.slice(6)}`)).toThrow(/not in the grid/);
    expect(solve(parse('abc/x../y../ade').puzzle)).toBeNull();
  });

  it('shares one daily grid and hides the answer', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.words).toEqual(b.state.words);
    expect(c.state.words).not.toEqual(a.state.words);
    expect(Object.keys(await a.view(0)).sort()).toEqual([
      'cells',
      'cols',
      'fixed',
      'hints',
      'level',
      'rows',
      'shape',
      'words',
      'wrong',
    ]);
  });

  it('moves words between spaces of their length', async () => {
    const m = await play(game, { content: GRID });
    expect(await m.refused(['fill', [[0, 0]]])).toMatch(/part of the puzzle/);
    await m.move(['fill', [[1, 1]]]);
    await m.move(['fill', [[3, 1]]]);
    expect(m.state.cells).toEqual([3, 0, 0, 1]);
    await m.move(['fill', [[1, 3]]]);
    expect(m.state.cells).toEqual([3, 0, 0, 1]);
    await m.move(['fill', [[1, 1]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([1]);
    await m.move(['hint']);
    expect(m.state.cells[1]).toBe(2);
  });

  it('ranks a solve and lets a bot finish', async () => {
    const m = await play(game, { content: GRID, daily: true });
    await m.move(['fill', fills(m.state)]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    const b = await play(game, { daily: false });
    await b.autoplay();
    expect(b.result?.winners).toEqual([0]);
  });
});
