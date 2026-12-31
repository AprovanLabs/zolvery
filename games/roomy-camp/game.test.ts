import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type SheetFill, type Strength, turnBoard } from 'zolvery';
import { play } from 'zolvery/test';
import { CROSS, faults, next, pairs, read, search, TENT, tentsOf } from './camp';
import { game } from './game';
import bank from './puzzles.txt';

// A T . .
// . . . T
// . . . A
// T A . .
const CAMP = 'AT.....T...ATA..';
const WAY = CAMP.split('').map((c) => (c === 'A' ? TENT : 0));
const fills = (cells: number[]) => tentsOf(cells).map((i): SheetFill => [i, TENT]);
const board = (...tents: number[]) => WAY.map((_, i) => (tents.includes(i) ? TENT : 0));

describe('roomy camp', () => {
  it('keeps a bank of distinct camps', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each<[Strength, number]>([
    ['easy', 6],
    ['medium', 8],
    ['hard', 10],
  ])('has one answer for %s camps', (level, size) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const text = turnBoard(puzzles.get(level, i).split(''), size, size, 7).join('');
      const camp = read(text);
      expect(camp.size).toBe(size);
      expect(onlySolution(search(camp))).toEqual(text.split('').map((c) => (c === 'A' ? TENT : 0)));
    }
  });

  it('rotates the daily camp and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.trees).toEqual(b.state.trees);
    expect(c.state.trees).not.toEqual(a.state.trees);
    expect(a.state.size).toBe(8);
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.size).toBe(6);
    expect(await easy.view(0)).not.toHaveProperty('solution');
  });

  it('spots broken rules', () => {
    const camp = read(CAMP);
    expect(camp.rows).toEqual([1, 0, 1, 1]);
    expect(faults(camp, WAY).why).toBe('');
    expect(faults(camp, board(0, 4)).why).toMatch(/touch/);
    expect(faults(camp, board(9)).why).toMatch(/side/);
    expect(faults({ ...camp, cols: [0, 1, 1, 1] }, board(0)).why).toMatch(/column/);
    expect(faults(camp, board(5)).why).toMatch(/row/);
    const shared = { size: 5, trees: [1, 23], rows: [2, 0, 0, 0, 0], cols: [1, 0, 1, 0, 0] };
    const cells = Array.from({ length: 25 }, (_, i) => (i === 0 || i === 2 ? TENT : 0));
    expect(faults(shared, cells).why).toMatch(/only one/);
    expect(pairs(shared, [0, 2])).toBe(1);
    expect(WAY[next({ ...camp, cells: board(), solution: WAY })]).toBe(TENT);
  });

  it('rejects broken and ambiguous camps', async () => {
    expect(() => read('xyz')).toThrow(/square/);
    expect(() => read('T...............')).toThrow(/one tent/);
    expect(() => read('AATT............')).toThrow(/touch/);
    expect(() => read('A..T............')).toThrow(/beside/);
    await expect(play(game, { content: 'A..AT.T...TA........A.....T...ATATAT' })).rejects.toThrow(
      /exactly one/,
    );
  });

  it('wins with every tent placed and leaves trees alone', async () => {
    const m = await play(game, { content: CAMP });
    await m.move(['fill', [[1, TENT]]]);
    expect(m.state.cells[1]).toBe(0);
    await m.move(['fill', [[2, CROSS], ...fills(WAY)]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('checks, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: CAMP });
    await m.move(['fill', [[0, CROSS]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([0]);
    await m.move(['hint']);
    expect(m.state.cells[0]).toBe(TENT);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
