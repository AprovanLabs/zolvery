import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import { digitsOf, flip, parse, search, sets, standing } from './runs';

const TEXT = '.../.12/.34';
const WAY = [0, 0, 0, 0, 1, 2, 0, 3, 4];

describe('kakuro', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each<[Strength, number]>([
    ['easy', 5],
    ['medium', 6],
    ['hard', 7],
  ])('has one answer for %s puzzles', (level, size) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const { puzzle, answer } = parse(flip(puzzles.get(level, i)));
      expect(puzzle.cols).toBe(size);
      expect(onlySolution(search(puzzle))).toEqual(answer);
    }
  });

  it('rotates the daily puzzle and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.runs).toEqual(b.state.runs);
    expect(c.state.runs).not.toEqual(a.state.runs);
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.cols).toBe(7);
    expect(await hard.view(0)).not.toHaveProperty('solution');
  });

  it('knows which sets make a clue', () => {
    expect(sets(2, 3).map(digitsOf)).toEqual([[1, 2]]);
    expect(sets(2, 17).map(digitsOf)).toEqual([[8, 9]]);
    expect(sets(3, 10)).toHaveLength(4);
    const run = parse(TEXT).puzzle.runs[0];
    expect(standing(run, WAY)).toBe('met');
    expect(standing(run, [0, 0, 0, 0, 5, 0, 0, 0, 0])).toBe('off');
    expect(standing(run, [0, 0, 0, 0, 1, 1, 0, 0, 0])).toBe('off');
    expect(flip(flip(TEXT))).toBe(TEXT);
  });

  it('rejects broken and ambiguous puzzles', async () => {
    expect(() => parse('abc')).toThrow(/solved grid/);
    expect(() => parse('.../.11/.34')).toThrow(/solved grid/);
    expect(() => parse('123/456/789')).toThrow(/solved grid/);
    await expect(play(game, { content: '.../.45/.54' })).rejects.toThrow(/exactly one/);
  });

  it('wins when every digit is right', async () => {
    const m = await play(game, { content: TEXT });
    await m.move(['fill', [[0, 5]]]);
    expect(m.state.cells[0]).toBe(0);
    await m.move(['fill', WAY.flatMap((v, i): SheetFill[] => (v ? [[i, v]] : []))]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('checks, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: TEXT });
    await m.move(['fill', [[4, 2]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([4]);
    await m.move(['hint']);
    expect(m.state.cells[4]).toBe(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
