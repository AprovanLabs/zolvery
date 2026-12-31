import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import { code, mirror, next, options, read, search, span } from './strips';

// [1 2] 3   3
//  2 [3 4]  7
// [4] 5 6   4
//  5  5 4
const FIELD = '123234456|3,7,4|5,5,4';
const WAY = [code(3, 0, 1), 0, 0, code(3, 1, 2), 0, 0, code(3, 0, 0), 0, 0];
const fills = WAY.flatMap((v, i): SheetFill[] => (v ? [[i, v]] : []));

describe('sumstrip', () => {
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
      const f = read(mirror(puzzles.get(level, i), 3));
      expect(f.size).toBe(size);
      const way = onlySolution(search(f))!;
      const down = f.cols.map(() => 0);
      f.rows.forEach((want, r) => {
        const { from, to } = span(size, way[r * size]);
        let sum = 0;
        for (let c = from; c <= to; c++) {
          sum += f.nums[r * size + c];
          down[c] += f.nums[r * size + c];
        }
        expect(sum).toBe(want);
      });
      expect(down).toEqual(f.cols);
    }
  });

  it('rotates the daily puzzle and sizes practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.nums).toEqual(b.state.nums);
    expect(c.state.nums).not.toEqual(a.state.nums);
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.size).toBe(6);
    expect(await hard.view(0)).not.toHaveProperty('solution');
  });

  it('finds the strips that fit', () => {
    const f = read(FIELD);
    expect(options(f)[0].map((s) => [s.from, s.to])).toEqual([
      [0, 1],
      [2, 2],
    ]);
    expect(onlySolution(search(f))).toEqual(WAY);
    expect(mirror(mirror(FIELD, 3), 3)).toBe(FIELD);
    expect(WAY[next({ ...f, cells: WAY.map(() => 0), solution: WAY })]).toBeGreaterThan(0);
  });

  it('rejects broken and ambiguous puzzles and bad strips', async () => {
    expect(() => read('abc')).toThrow(/digits/);
    expect(() => read('123234456|3,7|5,5,4')).toThrow(/digits/);
    await expect(play(game, { content: '111111111|1,1,1|1,1,1' })).rejects.toThrow(/exactly one/);
    const m = await play(game, { content: FIELD });
    await m.move([
      'fill',
      [
        [1, 2],
        [0, code(3, 2, 0)],
        [3, 20],
      ],
    ]);
    expect(m.state.cells).toEqual(WAY.map(() => 0));
  });

  it('wins when every strip is right', async () => {
    const m = await play(game, { content: FIELD });
    await m.move(['fill', fills]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('checks, hints, and lets the bot finish', async () => {
    const m = await play(game, { content: FIELD });
    await m.move(['fill', [[0, code(3, 2, 2)]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([0]);
    await m.move(['hint']);
    expect(m.state.cells[0]).toBe(WAY[0]);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
