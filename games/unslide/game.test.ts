import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength, turnBoard } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { bare, finished, help, options, type Pull, places, problem, read, search } from './ice';
import bank from './puzzles.txt';

// # . .
// . o .
// 2 1 .
const POND = '#...o.21.';
const WAY: Pull[] = [
  [1, 4],
  [0, 8],
];
const ice = (steps: Pull[] = []) => ({ ...read(POND), steps });

describe('unslide', () => {
  it('keeps a bank of distinct ponds', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
    for (const l of lines) read(l);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one answer for %s ponds', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 100) {
      const text = puzzles.get(level, i);
      const n = read(text).size;
      const pond = read(turnBoard(text.split(''), n, n, 6).join(''));
      const steps = onlySolution(search({ ...pond, steps: [] }, 2, 3000))!;
      expect(finished({ ...pond, steps })).toBe(true);
    }
  });

  it('rotates the daily pond and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.stops).toEqual(b.state.stops);
    expect(c.state.stops).not.toEqual(a.state.stops);
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.size).toBe(5);
    expect(await easy.view(0)).not.toHaveProperty('solution');
  });

  it('pulls stones away from what stopped them', () => {
    expect(options(ice())).toEqual([
      [1, 4],
      [1, 8],
    ]);
    expect(options(ice([[1, 4]]))).toEqual([[0, 8]]);
    expect(places(ice(WAY))).toEqual([8, 4]);
  });

  it('refuses bad pulls and ponds', async () => {
    const m = await play(game, { content: POND });
    expect(await m.refused(['step', [[0, [[0, 8]]]]])).toMatch(/couldn't/);
    expect(await m.refused(['step', [[0, [[5, 1]]]]])).toMatch(/Choose/);
    expect(problem(ice(WAY), [0, 8])).toMatch(/already/);
    expect(() => read('abc')).toThrow(/square/);
    expect(() => read('.........')).toThrow(/stones/);
    await expect(play(game, { content: 'o.....21.' })).rejects.toThrow(/exactly one/);
  });

  it('counts each arrangement once', () => {
    const r = search({ ...read('2.#....#1'), steps: [] });
    expect(r.found).toBe(1);
  });

  it('needs every mark covered', async () => {
    expect(bare(ice([[1, 8]]))).toEqual([4]);
    expect(finished(ice([[1, 8]]))).toBe(false);
    const m = await play(game, { content: POND });
    await m.move(['step', [[0, WAY]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('helps from any order', async () => {
    expect(help({ ...ice([[1, 8]]), solution: WAY })).toEqual([[1, 4]]);
    const other = { ...read('2.#....#1'), steps: [[1, 5]] as Pull[] };
    const solution: Pull[] = [
      [0, 6],
      [1, 5],
    ];
    expect(help({ ...other, solution })).toEqual([
      [1, 5],
      [0, 6],
    ]);
    const m = await play(game, { daily: true });
    await m.move(['hint']);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
    expect(await m.entries()).toEqual([]);
  });
});
