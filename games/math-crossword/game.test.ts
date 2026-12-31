import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import { calc, flip, holds, parse, search, spell } from './sums';

// 6 + ?4 = 10
//           /
//           5
//           =
//          ?2
const TEXT = '00>6+?4=10 02v10/5=?2';

describe('math crossword', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each<[Strength, number]>([
    ['easy', 5],
    ['medium', 9],
    ['hard', 13],
  ])('has one answer for %s puzzles', (level, tiles) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const { puzzle, answer } = parse(flip(puzzles.get(level, i)));
      expect(puzzle.tiles).toHaveLength(tiles);
      expect(puzzle.sums.every((s) => holds(s, answer))).toBe(true);
      expect(onlySolution(search(puzzle))).toEqual(answer);
    }
  });

  it('rotates the daily puzzle and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.sums).toEqual(b.state.sums);
    expect(c.state.given).not.toEqual(a.state.given);
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.tiles).toHaveLength(13);
    expect(await hard.view(0)).not.toHaveProperty('solution');
  });

  it('reads and writes equations', () => {
    expect(calc(12, '/', 4)).toBe(3);
    const { puzzle, answer } = parse(TEXT);
    expect(puzzle.tiles).toEqual([2, 4]);
    expect(spell(puzzle, answer)).toBe(TEXT);
    expect(flip(TEXT)).toBe('00v6+?4=10 20>10/5=?2');
  });

  it('rejects broken and ambiguous puzzles', async () => {
    expect(() => parse('abc')).toThrow(/equations/);
    expect(() => parse('00>6+?4=11')).toThrow(/equations/);
    expect(() => parse('00>6+?4=10 02v9-5=?4')).toThrow(/equations/);
    await expect(play(game, { content: '00>?6+?4=10' })).rejects.toThrow(/exactly one/);
  });

  it('moves a tile that is already placed and wins', async () => {
    const m = await play(game, { content: TEXT });
    await m.move([
      'fill',
      [
        [1, 2],
        [3, 4],
        [1, 7],
      ],
    ]);
    expect(m.state.cells[3]).toBe(0);
    expect(m.state.cells[1]).toBe(2);
    await m.move(['fill', [[8, 4]]]);
    await m.move(['fill', [[1, 4]]]);
    expect(m.state.cells[8]).toBe(0);
    await m.move(['fill', [[8, 2]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('checks, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: TEXT });
    await m.move(['fill', [[1, 2]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([1]);
    await m.move(['hint']);
    expect(m.state.cells[1]).toBe(4);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
