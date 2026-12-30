import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength, turnBoard } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import { broken, finished, help, length, problem, read, search, shapeOf } from './trail';

// S * 1
// 1 . .
// H . 1
const MAP = 'S*11..H.1';
const WAY = [1, 2, 5, 8, 7, 4, 3, 6];
const at = () => play(game, { content: MAP });

describe('tallywalk', () => {
  it('keeps a bank of distinct walks', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
    for (const l of lines) read(l);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one path through %s walks', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 150) {
      const n = shapeOf(puzzles.get(level, i)).rows;
      const map = turnBoard(puzzles.get(level, i).split(''), n, n, 5).join('');
      const steps = onlySolution(search(map, 2, 3000))!;
      expect(steps).toHaveLength(length(map) - 1);
      expect(finished({ map, steps })).toBe(true);
    }
  });

  it('rotates the daily walk and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.map).toBe(b.state.map);
    expect(c.state.map).not.toBe(a.state.map);
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.map).toHaveLength(25);
    expect(await easy.view(0)).not.toHaveProperty('solution');
  });

  it('walks forward and back', async () => {
    const m = await at();
    await m.move(['step', [[0, [1, 2, 5]]]]);
    expect(m.state.steps).toEqual([1, 2, 5]);
    await m.move(['step', [[1, []]]]);
    expect(m.state.steps).toEqual([1]);
  });

  it('refuses bad steps and maps', async () => {
    const m = await at();
    expect(await m.refused(['step', [[0, [4]]]])).toMatch(/beside/);
    expect(await m.refused(['step', [[0, [9]]]])).toMatch(/no such/);
    expect(await m.refused(['step', [[0, [1, 0]]]])).toMatch(/already/);
    expect(problem({ map: 'S#..', steps: [] }, 1)).toMatch(/tree/);
    await expect(play(game, { content: 'abc' })).rejects.toThrow(/square/);
    await expect(play(game, { content: 'S*1...H.1' })).rejects.toThrow(/exactly one/);
  });

  it('spots wrong counts', () => {
    expect(broken({ map: MAP, steps: [3, 4, 7, 8] })).toEqual([3, 8]);
    expect(broken({ map: 'S*0H', steps: [1] })).toEqual([2]);
    expect(finished({ map: MAP, steps: [3, 6] })).toBe(false);
    expect(search('S*1...H.1').found).toBe(2);
    expect(search(MAP).list[0]).toEqual(WAY);
  });

  it('wins at home', async () => {
    const m = await at();
    await m.move(['step', [[0, WAY]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('helps and lets the bot finish', async () => {
    expect(help({ map: MAP, steps: [3], solution: WAY })).toEqual(WAY.slice(0, 4));
    const m = await play(game, { daily: true });
    await m.move(['hint']);
    expect(m.state.steps.length).toBeGreaterThan(2);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
    expect(await m.entries()).toEqual([]);
  });
});
