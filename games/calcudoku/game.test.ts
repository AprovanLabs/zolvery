import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { clashes, made, read, search, turn } from './cages';
import { game } from './game';
import bank from './puzzles.txt';

// 1 2 3
// 2 3 1
// 3 1 2
const TEXT = 'aabccdeff|2*,3,1-,1,3,3+';
const WAY = [1, 2, 3, 2, 3, 1, 3, 1, 2];

describe('calcudoku', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each<[Strength, number]>([
    ['easy', 4],
    ['medium', 5],
    ['hard', 6],
  ])('has one answer for %s puzzles', (level, size) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const p = read(turn(puzzles.get(level, i), 5));
      expect(p.size).toBe(size);
      const way = onlySolution(search(p))!;
      expect(clashes(p, way).size).toBe(0);
      for (const c of p.cages)
        expect(
          made(
            c.op,
            c.cells.map((j) => way[j]),
          ),
        ).toBe(c.target);
    }
  });

  it('rotates the daily puzzle and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.cages).toEqual(b.state.cages);
    expect(c.state.cages).not.toEqual(a.state.cages);
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.size).toBe(6);
    expect(await hard.view(0)).not.toHaveProperty('solution');
  });

  it('works out each operation', () => {
    expect(made('+', [1, 2, 3])).toBe(6);
    expect(made('*', [2, 3, 4])).toBe(24);
    expect(made('-', [2, 5])).toBe(3);
    expect(made('/', [3, 6])).toBe(2);
    expect(onlySolution(search(read(TEXT)))).toEqual(WAY);
    expect(turn(turn(TEXT, 3), 3)).toBe(TEXT);
  });

  it('rejects broken and ambiguous puzzles', async () => {
    expect(() => read('abc')).toThrow(/letter per cell/);
    expect(() => read('abacbcbac|6+,6+,6+')).toThrow(/letter per cell/);
    expect(() => read('aaabbbccc|3-,6+,6+')).toThrow(/letter per cell/);
    await expect(play(game, { content: 'aaabbbccc|6+,6+,6+' })).rejects.toThrow(/exactly one/);
  });

  it('wins when every number is right', async () => {
    const m = await play(game, { content: TEXT });
    expect(m.state.fixed).toEqual([2, 5, 6]);
    await m.move(['fill', [[0, 5]]]);
    expect(m.state.cells[0]).toBe(0);
    await m.move(['fill', WAY.flatMap((v, i): SheetFill[] => (m.state.cells[i] ? [] : [[i, v]]))]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('checks, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: TEXT });
    await m.move(['fill', [[0, 2]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([0]);
    await m.move(['hint']);
    expect(m.state.cells[0]).toBe(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
