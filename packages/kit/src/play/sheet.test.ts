import { describe, expect, it } from 'vitest';
import { defineGame } from '../core';
import { chance, deriveSeed } from '../runtime';
import { play } from '../test';
import {
  editSteps,
  fillSheet,
  fillsBetween,
  onlySolution,
  puzzleBank,
  type SearchSpace,
  type Sheet,
  sharedSteps,
  sheetPuzzle,
  solutions,
  stepPuzzle,
  turnBoard,
  turnOfDay,
} from './sheet';

/** Fills `n` cells with 1 or 2 so that they add up to `sum`. */
function adding(n: number, sum: number): SearchSpace<number[], number> {
  const cells: number[] = [];
  const total = () => cells.reduce((a, b) => a + b, 0);
  return {
    choices: () => (cells.length < n ? [1, 2] : total() === sum ? null : []),
    play: (c) => void cells.push(c),
    undo: () => void cells.pop(),
    answer: () => cells.slice(),
  };
}

describe('solutions', () => {
  it('counts up to the limit', () => {
    expect(onlySolution(solutions(adding(3, 6)))).toEqual([2, 2, 2]);
    expect(solutions(adding(3, 4), 9).found).toBe(3);
    expect(solutions(adding(3, 4)).found).toBe(2);
    expect(onlySolution(solutions(adding(3, 4)))).toBeNull();
    expect(solutions(adding(3, 9))).toEqual({ found: 0, list: [], cut: false });
  });

  it('stops at its budget', () => {
    const s = solutions(adding(3, 6), 2, 2);
    expect(s.cut).toBe(true);
    expect(onlySolution(s)).toBeNull();
  });
});

describe('puzzle banks', () => {
  it('rotates by day and picks by level', async () => {
    const r = chance(await deriveSeed('bank'));
    const bank = puzzleBank('a\nb\n\nc\nd\n\ne\n');
    expect(bank.count('easy')).toBe(2);
    expect(bank.get('hard', 0)).toBe('e');
    expect(bank.pick('hard', r)).toBe('e');
    const days = ['2026-01-01', '2026-01-02', '2026-01-03'].map((d) => bank.pick('medium', r, d));
    expect(days[0]).not.toBe(days[1]);
    expect(days[0]).toBe(days[2]);
    expect(puzzleBank('x\ny').count('hard')).toBe(2);
  });

  it('turns and mirrors boards', () => {
    const sq = [1, 2, 3, 4];
    const all = new Set([0, 1, 2, 3, 4, 5, 6, 7].map((w) => turnBoard(sq, 2, 2, w).join()));
    expect(all.size).toBe(8);
    expect(turnBoard([1, 2, 3, 4, 5, 6], 2, 3, 2)).toEqual([3, 2, 1, 6, 5, 4]);
    expect(turnBoard([1, 2, 3, 4, 5, 6], 2, 3, 5)).toEqual([4, 5, 6, 1, 2, 3]);
  });
});

describe('sheetPuzzle', () => {
  interface P {
    sum: number;
  }
  const base = {
    name: 'Sums',
    description: 'Add up.',
    solve: (p: P) => onlySolution(solutions(adding(3, p.sum))),
    most: 3,
  };
  const game = defineGame(
    sheetPuzzle<P>({
      ...base,
      make: (level) => (level === 'easy' ? '3' : '6'),
      read: (t) => ({ sum: Number(t) }),
      given: () => [0, 0, 0],
    }),
  );

  it('hides the answer and ranks a daily solve', async () => {
    const m = await play(game);
    expect(m.state.level).toBeNull();
    expect(await m.view(0)).not.toHaveProperty('solution');
    await m.move([
      'fill',
      [
        [0, 2],
        [1, 2],
        [2, 2],
      ],
    ]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('plays practice at a chosen level', async () => {
    const m = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(m.state.sum).toBe(3);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved easy Sums');
  });

  it('refuses bad puzzles and moves', async () => {
    await expect(play(game, { content: '4' })).rejects.toThrow(/exactly one/);
    await expect(play(game, { content: 5 })).rejects.toThrow(/text/);
    const m = await play(game);
    expect(await m.refused(['fill', []])).toMatch(/Choose/);
    expect(await m.refused(['fill', [[3, 1]]])).toMatch(/no such cell/);
    expect(await m.refused(['fill', [[0, 4]]])).toMatch(/can't go/);
    expect(await m.refused(['check'])).toMatch(/first/);
  });

  it('checks and fixes mistakes first', async () => {
    const m = await play(game);
    await m.move(['fill', [[2, 1]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([2]);
    await m.move(['hint']);
    expect(m.state.cells).toEqual([0, 0, 2]);
    expect(m.state.wrong).toEqual([]);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
    expect(await m.entries()).toEqual([]);
  });

  it('works without text, with fixed cells and marks for empty ones', async () => {
    const other = defineGame(
      sheetPuzzle<P>({
        ...base,
        make: (_, __, day) => ({ sum: day ? 1 : 2 }),
        solve: (p) => [1, p.sum, 0],
        given: () => [1, 0, 0],
        blank: 3,
      }),
    );
    const m = await play(other, { daily: true });
    expect(m.state).toMatchObject({ sum: 1, level: null, fixed: [0] });
    expect(await m.refused(['fill', [[0, 2]]])).toMatch(/part of the puzzle/);
    await m.move(['fill', [[1, 3]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([1]);
    await m.move([
      'fill',
      [
        [2, 3],
        [1, 1],
      ],
    ]);
    expect(m.result?.label).toBe('Solved with 1 hint');
    const p = await play(other, { daily: false });
    expect(p.state).toMatchObject({ sum: 2, level: 'medium' });
  });

  it('works out how to undo fills', () => {
    const s: Sheet = { cells: [0, 1, 2], wrong: [1, 2], hints: 1, level: null };
    const t = fillSheet(s, [
      [0, 2],
      [1, 0],
    ]);
    expect(t.wrong).toEqual([2]);
    expect(fillSheet(t, fillsBetween(t.cells, s.cells)).cells).toEqual(s.cells);
  });
});

describe('stepPuzzle', () => {
  // Counts up to `top`.
  const game = defineGame(
    stepPuzzle<{ top: number }, number>({
      name: 'Count',
      description: 'Count up.',
      make: () => '3',
      read: (t) => ({ top: Number(t) }),
      solve: ({ top }) => (top ? Array.from({ length: top }, (_, i) => i + 1) : null),
      problem: (_, n) => (n > 0 && n <= 9 ? '' : 'Pick a digit'),
      done: (s) => s.steps.join() === Array.from({ length: s.top }, (_, i) => i + 1).join(),
    }),
  );

  it('takes and takes back steps', async () => {
    const m = await play(game);
    expect(await m.view(0)).not.toHaveProperty('solution');
    await m.move([
      'step',
      [
        [0, [1, 5]],
        [1, [2]],
      ],
    ]);
    expect(m.state.steps).toEqual([1, 2]);
    await m.move(['step', [[2, [3]]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
  });

  it('refuses bad edits and puzzles', async () => {
    await expect(play(game, { content: '0' })).rejects.toThrow(/exactly one/);
    const m = await play(game);
    expect(await m.refused(['step', []])).toMatch(/Choose/);
    expect(await m.refused(['step', [[1, []]]])).toMatch(/no such/);
    expect(await m.refused(['step', [[0, [0]]]])).toMatch(/digit/);
  });

  it('hints past mistakes and lets the bot finish', async () => {
    const m = await play(game, { daily: false });
    await m.move(['step', [[0, [1, 7]]]]);
    await m.move(['hint']);
    expect(m.state.steps).toEqual([1, 2]);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved medium Count with 1 hint');
  });

  it('ranks by fewest steps and lets a longer solve wait', async () => {
    const race = defineGame(
      stepPuzzle<{ top: number }, number>({
        name: 'Race',
        description: 'Reach the top.',
        make: () => ({ top: 4 }),
        solve: () => [2, 2],
        problem: () => '',
        done: (s) => s.steps.reduce((a, b) => a + b, 0) >= s.top,
        fewest: 'Fewest steps',
        label: (s) => `Done in ${s.steps.length}`,
      }),
    );
    const m = await play(race, { daily: true });
    expect(await m.refused(['finish'])).toMatch(/Finish/);
    await m.move(['step', [[0, [1, 1, 2]]]]);
    expect(m.result).toBeNull();
    await m.move(['finish']);
    expect(m.result?.label).toBe('Done in 3');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 3 }]);
    const quick = await play(race, { daily: true });
    await quick.move(['step', [[0, [2, 2]]]]);
    expect(quick.result?.label).toBe('Done in 2');
  });

  it('ranks by a score and reveals the best solve afterwards', async () => {
    const sum = defineGame(
      stepPuzzle<{ n: number }, number>({
        name: 'Sum',
        description: 'Pick two.',
        make: () => ({ n: 2 }),
        solve: () => [5, 5],
        problem: () => '',
        done: (s) => s.steps.length === s.n,
        ranked: {
          title: 'Highest',
          score: (s) => s.steps.reduce((a, b) => a + b, 0),
          reveal: true,
        },
      }),
    );
    const m = await play(sum, { daily: true });
    await m.move(['step', [[0, [1, 2]]]]);
    expect(m.result).toBeNull();
    expect((await m.view(0)).answer).toBeUndefined();
    await m.move(['finish']);
    expect((await m.view(0)).answer).toEqual([5, 5]);
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 3 }]);
    const top = await play(sum, { daily: true });
    await top.move(['step', [[0, [4, 6]]]]);
    expect(top.result?.winners).toEqual([0]);
  });

  it('compares and edits sequences', async () => {
    expect(sharedSteps([[1, 2], [3]], [[1, 2], [4]])).toBe(1);
    const s = { steps: [1, 2], hints: 0, level: null };
    expect(editSteps(s, [[1, [9]]]).steps).toEqual([1, 9]);
    const r = chance(await deriveSeed('turn'));
    expect(turnOfDay(r, '2026-01-01')).toBe(turnOfDay(r, '2026-01-09'));
  });
});
