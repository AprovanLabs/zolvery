import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import {
  clueCount,
  divided,
  finished,
  fitted,
  help,
  isSea,
  mirror,
  options,
  problem,
  read,
  search,
  shapeOf,
  write,
} from './valley';

//  . S . .   3
//  . | . .   2
//  . . . <   1
//  . o . o   1
const MAP = '3333/2222/1111/1111 b4 |b3 d2< b1+d1';
const WAY = [5, 9, 10, 14, 18];
const at = () => play(game, { content: MAP });

describe('mill without a river', () => {
  it('keeps a bank of distinct valleys with every kind of clue', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
    for (const l of lines) {
      const v = read(l);
      expect(write(v)).toBe(l);
      expect(v.bridges.length && v.mills.length && v.pairs.length).toBeTruthy();
    }
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one river through %s valleys', (level) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 25) {
      const v = read(puzzles.get(level, i));
      const steps = onlySolution(search(v, 2, 1000))!;
      expect(steps).toBeTruthy();
      expect(isSea(v, steps[steps.length - 1])).toBe(true);
      steps.forEach((s, k) => {
        expect(problem({ ...v, steps: steps.slice(0, k) }, s)).toBe('');
      });
      expect(finished({ ...v, steps })).toBe(true);
      // The cottages' marks decide something.
      expect(search(v, 2, 3000, { loose: true }).found).toBe(2);
      const turned = mirror(v);
      const { all } = shapeOf(v);
      expect(onlySolution(search(turned))).toEqual(
        steps.map((s) => all.at(all.row(s), v.cols - 1 - all.col(s))),
      );
    }
  });

  it('reads, writes, and mirrors valleys', () => {
    const v = read(MAP);
    expect(write(v)).toBe(MAP);
    expect(write(mirror(v))).toBe('3333/2222/1111/1111 c4 |c3 a2> c1+a1');
    expect(mirror(mirror(v))).toEqual(v);
  });

  it('rotates the daily valley and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(write(a.state)).toBe(write(b.state));
    expect(write(c.state)).not.toBe(write(a.state));
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.heights).toHaveLength(25);
    expect(await easy.view(0)).not.toHaveProperty('solution');
  });

  it('refuses bad steps and valleys', async () => {
    const m = await at();
    expect(await m.refused(['step', [[0, [9]]]])).toMatch(/end of the river/);
    expect(await m.refused(['step', [[0, [40]]]])).toMatch(/no such/);
    expect(await m.refused(['step', [[0, [5, 1]]]])).toMatch(/already/);
    expect(await m.refused(['step', [[0, [5, 6]]]])).toMatch(/straight under/);
    expect(await m.refused(['step', [[0, [2, 6, 5]]]])).toMatch(/under a bridge/);
    expect(await m.refused(['step', [[0, [2, 6, 7, 3]]]])).toMatch(/uphill/);
    expect(await m.refused(['step', [[0, [5, 9, 10, 11]]]])).toMatch(/mill/);
    expect(await m.refused(['step', [[0, [5, 9, 13]]]])).toMatch(/cottage/);
    expect(() => read('abc')).toThrow(/3 to 9/);
    expect(() => read('333/222/111 b2')).toThrow(/top row/);
    expect(() => read('333/222/111 b3 a1<')).toThrow(/open ground/);
    expect(() => read('333/222/111 b3 |b3')).toThrow(/taken/);
    await expect(play(game, { content: '333/222/111 b3' })).rejects.toThrow(/exactly one/);
  });

  it('judges clues as the river is drawn', () => {
    const v = read(MAP);
    expect(clueCount(v)).toBe(3);
    expect(options({ ...v, steps: [5] })).toEqual([9]);
    expect(fitted({ ...v, steps: [5] })).toBe(1);
    expect(fitted({ ...v, steps: [5, 9, 10] })).toBe(2);
    expect(divided({ ...v, steps: [5, 9, 10] }, v.pairs[0])).toBe(false);
    expect(divided({ ...v, steps: [5, 9, 10, 14] }, v.pairs[0])).toBe(true);
    expect(finished({ ...v, steps: WAY.slice(0, 4) })).toBe(false);
    expect(finished({ ...v, steps: [5, 9, 8, 12, 16] })).toBe(false);
    expect(search(v).list[0]).toEqual(WAY);
  });

  it('waits after a wrong river and wins on the right one', async () => {
    const m = await at();
    await m.move(['step', [[0, [5, 9, 8, 12, 16]]]]);
    expect(m.result).toBeFalsy();
    await m.move(['step', [[2, WAY.slice(2)]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('helps and lets the bot finish', async () => {
    expect(help({ ...read(MAP), steps: [0], solution: WAY })).toEqual([5, 9]);
    const m = await play(game, { daily: true });
    await m.move(['hint']);
    expect(m.state.steps.length).toBeGreaterThan(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 1 hint');
    expect(await m.entries()).toEqual([]);
  });
});
