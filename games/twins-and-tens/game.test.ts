import { describe, expect, it } from 'vitest';
import { puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { after, help, match, moves, parse, reach, search, spell } from './pairs';
import bank from './puzzles.txt';

// 3 5 7
// 1 5 9
const TEXT = '357/159';

describe('twins and tens', () => {
  it('keeps a bank of distinct puzzles that can be cleared', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
    for (let i = 0; i < lines.length; i += 40) {
      const { puzzle, way } = parse(lines[i]);
      expect(after(puzzle, way!).every((v) => !v)).toBe(true);
    }
  });

  it.each<[Strength, number]>([
    ['easy', 20],
    ['medium', 36],
    ['hard', 42],
  ])('sizes %s boards', async (level, size) => {
    expect(parse(puzzleBank(bank).get(level, 0)).puzzle.nums).toHaveLength(size);
    const m = await play(game, { daily: false, settings: { level } });
    expect(m.state.nums).toHaveLength(size);
    expect(await m.view(0)).not.toHaveProperty('solution');
  });

  it('rotates the daily puzzle', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.nums).toEqual(b.state.nums);
    expect(c.state.nums).not.toEqual(a.state.nums);
  });

  it('pairs matches along clear lines', () => {
    expect(match(4, 4)).toBe(true);
    expect(match(4, 6)).toBe(true);
    expect(match(4, 5)).toBe(false);
    const { puzzle } = parse(TEXT);
    expect(moves(puzzle, puzzle.nums)).toEqual([[1, 4]]);
    expect(reach(puzzle, after(puzzle, [[1, 4]]), 0)).toContain(2);
    const way = search(puzzle)!;
    expect(way).toHaveLength(3);
    expect(parse(spell(puzzle, way)).way).toEqual(way);
  });

  it('rejects broken boards', async () => {
    expect(() => parse('abc')).toThrow(/rows of digits/);
    expect(() => parse('123/456/789')).toThrow(/rows of digits/);
    expect(() => parse(`${TEXT}=AC`)).toThrow(/clear the board/);
    await expect(play(game, { content: '12/34' })).rejects.toThrow(/No way/);
  });

  it('refuses bad pairs and wins on a clear board', async () => {
    const m = await play(game, { content: TEXT });
    expect(await m.refused(['step', [[0, [[0, 2]]]]])).toMatch(/clear straight line/);
    expect(await m.refused(['step', [[0, [[0, 1]]]]])).toMatch(/add to 10/);
    await m.refused(['step', [[0, [[0, 99]]]]]);
    await m.move([
      'step',
      [
        [
          0,
          [
            [1, 4],
            [0, 2],
            [3, 5],
          ],
        ],
      ],
    ]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('takes back a dead end on a hint', async () => {
    const { puzzle, way } = parse('47766/26246/22776/27748=IJOSNRHTMQDEBCKLFPAG');
    expect(help({ ...puzzle, steps: [[12, 17]], solution: way! })).toEqual([way![0]]);
    expect(help({ ...puzzle, steps: [way![0]], solution: way! })).toEqual(way!.slice(0, 2));
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    await m.move(['hint']);
    expect(m.state.steps).toHaveLength(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved easy Twins and Tens with 1 hint');
  });
});
