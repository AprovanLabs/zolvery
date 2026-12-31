import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { finished, pathsOf, read, search, shapeOf } from './paths';
import bank from './puzzles.txt';

const puzzles = puzzleBank(bank);
// 1 . . 1
// 2 . . 2
// 3 . . 3
// 4 . . 4
const MAP = '1..12..23..34..4';
const ROWS = [0, 4, 8, 12].map((a) => [a, a + 1, a + 2, a + 3]);

describe('join the pairs', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each<[Strength, number]>([
    ['easy', 5],
    ['medium', 6],
    ['hard', 7],
  ])('has one answer that fills %s boards', (level, n) => {
    for (let i = 0; i < puzzles.count(level); i += 40) {
      const map = puzzles.get(level, i);
      expect(shapeOf(map).rows).toBe(n);
      const steps = onlySolution(search(map, 2, 1500))!;
      expect(finished({ map, steps })).toBe(true);
    }
  });

  it('rotates the daily puzzle and hides the answer', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.map).toBe(b.state.map);
    expect(c.state.map).not.toBe(a.state.map);
    expect(await a.view(0)).not.toHaveProperty('solution');
  });

  it('rejects broken and ambiguous boards', async () => {
    expect(() => read('12')).toThrow(/square/);
    expect(() => read('1..12...........')).toThrow(/exactly twice/);
    await expect(play(game, { content: '1..1........2..2' })).rejects.toThrow(/exactly one/);
  });

  it('refuses bad paths', async () => {
    const m = await play(game, { content: MAP });
    expect(await m.refused(['step', [[0, [[1, 2]]]]])).toMatch(/Start on a number/);
    expect(await m.refused(['step', [[0, [[0, 2]]]]])).toMatch(/up, down/);
    expect(await m.refused(['step', [[0, [[0, 4]]]]])).toMatch(/another number/);
    expect(await m.refused(['step', [[0, [[0, 99]]]]])).toMatch(/no such square/);
  });

  it('cuts a crossed path and needs a full board', () => {
    const map = '1......2.....1.2';
    const paths = pathsOf({
      map,
      steps: [
        [0, 1, 2],
        [7, 6, 2],
      ],
    });
    expect(paths).toEqual([
      [0, 1],
      [7, 6, 2],
    ]);
    expect(
      finished({
        map: '1..1........2..2',
        steps: [
          [0, 1, 2, 3],
          [12, 13, 14, 15],
        ],
      }),
    ).toBe(false);
  });

  it('wins, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: MAP });
    await m.move(['step', [[0, ROWS]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);

    const h = await play(game, { content: MAP });
    await h.move(['step', [[0, [ROWS[3].slice().reverse(), [0, 1, 5]]]]]);
    await h.move(['hint']);
    expect(h.state.steps).toHaveLength(2);
    await h.autoplay();
    expect(h.result?.label).toBe('Solved with 1 hint');
  });
});
