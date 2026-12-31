import { describe, expect, it } from 'vitest';
import { puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { CROSS, pack, read, SHADE, settle, solve, unpack } from './picture';
import bank from './puzzles.txt';

const PLUS = 'Plus|..#../..#../#####/..#../..#..';

describe('nonogram', () => {
  it.each<[Strength, number]>([
    ['easy', 8],
    ['medium', 10],
    ['hard', 12],
  ])('solves %s pictures line by line', (level, size) => {
    const puzzles = puzzleBank(bank);
    expect(puzzles.count(level)).toBeGreaterThan(50);
    for (let i = 0; i < puzzles.count(level); i += 40) {
      const text = unpack(puzzles.get(level, i));
      const p = read(text);
      expect(p.size).toBe(size);
      expect(p.title).toBeTruthy();
      const cells = text
        .slice(text.indexOf('|') + 1)
        .replace(/\//g, '')
        .split('')
        .map((ch) => (ch === '#' ? SHADE : 0));
      expect(solve(p)).toEqual(cells);
      expect(pack(size, cells, p.title)).toBe(puzzles.get(level, i));
    }
  });

  it('reasons about one line', () => {
    expect(settle([3], [0, 0, 0, 0, 0])).toEqual([0, 0, SHADE, 0, 0]);
    expect(settle([], [0, 0])).toEqual([CROSS, CROSS]);
    expect(settle([1], [SHADE, 0, SHADE])).toBeNull();
  });

  it('rejects broken and ambiguous pictures', async () => {
    expect(() => read('##/##')).toThrow(/square/);
    await expect(play(game, { content: '#..../.#.../...../...../.....' })).rejects.toThrow(
      /exactly one/,
    );
  });

  it('hides the title until solved', async () => {
    const m = await play(game, { content: PLUS });
    expect((await m.view(0)).title).toBe('');
    expect(await m.view(0)).not.toHaveProperty('solution');
    await m.move(['fill', [[0, CROSS]]]);
    const fills = m.state.solution.flatMap((v, i): SheetFill[] => (v ? [[i, v]] : []));
    await m.move(['fill', fills]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect((await m.view(0)).title).toBe('Plus');
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('rotates daily pictures and hints', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.title).toBe(b.state.title);
    expect(c.state.title).not.toBe(a.state.title);
    await a.move(['hint']);
    expect(a.state.cells.filter((v) => v === SHADE)).toHaveLength(1);
    await a.autoplay();
    expect(a.result?.label).toBe('Solved with 1 hint');
  });
});
