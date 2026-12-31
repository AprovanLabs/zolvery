import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { between, fault, pack, planting, read, search, unpack } from './plots';
import bank from './puzzles.txt';

// 3 . .
// . . 2
// 4 . .
const FIELD = '3:0=3,5=2,6=4';

describe('garden plots', () => {
  it.each<[Strength, number]>([
    ['easy', 6],
    ['medium', 8],
    ['hard', 10],
  ])('has one answer for %s fields', (level, size) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const g = unpack(puzzles.get(level, i));
      expect(g.size).toBe(size);
      expect(pack(g)).toBe(puzzles.get(level, i));
      expect(onlySolution(search(g))).not.toBeNull();
    }
  });

  it('judges plots', () => {
    const g = read(FIELD);
    expect(fault(g, between(3, 2, 0))).toBe('');
    expect(fault(g, between(3, 1, 2))).toMatch(/needs one number/);
    expect(fault(g, between(3, 0, 5))).toMatch(/only one/);
    expect(fault(g, between(3, 0, 1))).toMatch(/has 2 squares and needs 3/);
  });

  it('rejects broken and ambiguous fields', async () => {
    expect(() => read('nope')).toThrow(/size/);
    expect(() => read('3:0=3')).toThrow(/add up/);
    expect(() => read('3:0=3,0=6')).toThrow(/once/);
    await expect(play(game, { content: '4:5=8,10=8' })).rejects.toThrow(/exactly one/);
  });

  it('replaces overlapped plots and wins when full', async () => {
    const m = await play(game, { content: FIELD });
    await m.move(['fill', planting(m.state, between(3, 4, 5))]);
    await m.move(['fill', planting(m.state, between(3, 3, 7))]);
    expect(m.state.cells[5]).toBe(0);
    await m.move(['fill', planting(m.state, between(3, 0, 2))]);
    await m.move(['fill', planting(m.state, between(3, 5, 8))]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('plants a whole plot as a hint', async () => {
    const m = await play(game, { daily: true, day: '2026-12-31' });
    expect(m.state.size).toBe(8);
    expect(await m.view(0)).not.toHaveProperty('solution');
    await m.move(['hint']);
    const v = m.state.cells.find(Boolean)!;
    expect(m.state.cells.filter((x) => x === v)).toHaveLength(
      m.state.solution.filter((x) => x === v).length,
    );
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
  });
});
