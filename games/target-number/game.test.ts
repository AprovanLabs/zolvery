import { describe, expect, it } from 'vitest';
import { puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import {
  calc,
  cleared,
  help,
  PER,
  places,
  read,
  roundOf,
  type Step,
  solve,
  solveAll,
  written,
} from './sums';

const TEXT = '2 3 4 5=14;2 4 6 8=20;3 3 5 7=30';
const ADD: Step[] = [
  [0, '+', 1],
  [1, '+', 2],
  [2, '+', 3],
];

describe('target number', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(800);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('solves %s puzzles', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const p = read(puzzles.get(level, i));
      const steps = solveAll(p)!;
      expect(cleared({ ...p, steps })).toBe(3);
    }
  });

  it('keeps answers whole and positive', () => {
    expect(calc(6, '/', 3)).toBe(2);
    expect(calc(6, '/', 4)).toBe(0);
    expect(calc(3, '-', 3)).toBe(0);
    expect(calc(3, '-', 6)).toBe(0);
    expect(solve([2, 2, 2, 2], 99)).toBe(null);
    expect(places([2, 3, 4, 5], ADD)).toEqual([0, 0, 0, 14]);
  });

  it('writes the working out', () => {
    const w = written(
      [2, 3, 4, 5],
      [
        [0, '+', 1],
        [1, '*', 2],
        [3, '-', 2],
      ],
    );
    expect(w.lines[0]).toBe('2 + 3 = 5');
    expect(w.text[2]).toBe('5 − (2 + 3) × 4');
  });

  it('shares one daily puzzle', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.rounds).toEqual(b.state.rounds);
    expect(c.state.rounds).not.toEqual(a.state.rounds);
    expect(await a.view(0)).not.toHaveProperty('solution');
  });

  it('refuses bad steps and puzzles', async () => {
    const m = await play(game, { content: TEXT });
    expect(await m.refused(['step', [[0, [[0, '-', 1]]]]])).toMatch(/larger/);
    expect(await m.refused(['step', [[0, [[3, '/', 1]]]]])).toMatch(/evenly/);
    expect(await m.refused(['step', [[0, [[0, '+', 0]]]]])).toMatch(/different/);
    expect(await m.refused(['step', [[0, [ADD[0], [0, '+', 2]]]]])).toMatch(/used up/);
    const miss: Step[] = [[0, '*', 1], [1, '+', 2], [2, '+', 3], ADD[0]];
    expect(await m.refused(['step', [[0, miss]]])).toMatch(/Undo/);
    expect(roundOf({ ...read(TEXT), steps: miss.slice(0, PER) })).toBe(0);
    await expect(play(game, { content: '1 2 3=6' })).rejects.toThrow(/rounds/);
    await expect(play(game, { content: '1 1 1 1=9;1 1 1 1=4;1 1 1 1=4' })).rejects.toThrow(
      /solution/,
    );
  });

  it('helps from where the player is', () => {
    const p = read(TEXT);
    const solution = solveAll(p)!;
    expect(help({ ...p, steps: [[2, '+', 3]], solution })).toHaveLength(2);
    expect(help({ ...p, steps: [[2, '+', 3]], solution })[0]).toEqual([2, '+', 3]);
  });

  it('wins after three targets', async () => {
    const m = await play(game, { content: TEXT });
    await m.autoplay();
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    const h = await play(game, { daily: true });
    await h.move(['hint']);
    await h.autoplay();
    expect(await h.entries()).toHaveLength(0);
  });
});
