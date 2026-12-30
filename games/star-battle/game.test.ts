import { describe, expect, it } from 'vitest';
import type { SheetFill, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import { BANK } from './puzzles';
import { CROSS, clash, find, read, ruledOut, STAR, spell, vary } from './stars';

const PUZZLE = BANK.get('easy', 0);
const SKY = read(PUZZLE);
const SOLUTION = find(SKY).list[0];
const STARS = SOLUTION.flatMap((v, i) => (v ? [i] : []));
const EMPTY = SOLUTION.indexOf(0);
const LEVELS: [Strength, number][] = [
  ['easy', 6],
  ['medium', 8],
  ['hard', 9],
];

describe('star battle', () => {
  it.each(LEVELS)('has one solution for sampled %s puzzles', (level, size) => {
    expect(BANK.count(level)).toBeGreaterThanOrEqual(200);
    for (let i = 0; i < BANK.count(level); i += 67) {
      const sky = read(BANK.get(level, i));
      expect(sky.size).toBe(size);
      expect(find(sky)).toMatchObject({ found: 1, cut: false });
    }
  });

  it('turns a puzzle without changing it', () => {
    const other = vary(PUZZLE, 5);
    expect(spell(read(other))).toBe(other);
    expect(find(read(other)).found).toBe(1);
  });

  it('spots clashing stars', () => {
    const sky = { size: 5, regions: Array.from({ length: 25 }, (_, i) => (i < 12 ? 0 : 1)) };
    expect(clash(sky, 0, 4)).toMatch(/row/);
    expect(clash(sky, 0, 20)).toMatch(/column/);
    expect(clash(sky, 0, 7)).toMatch(/region/);
    expect(clash(sky, 11, 17)).toMatch(/touch/);
    expect(clash(sky, 0, 12)).toBeNull();
    expect(STARS.every((a) => STARS.every((b) => a === b || !clash(SKY, a, b)))).toBe(true);
    expect(ruledOut(SKY, STARS[0]).some((i) => SOLUTION[i])).toBe(false);
  });

  it('rejects broken and ambiguous puzzles', async () => {
    await expect(play(game, { content: 'abc' })).rejects.toThrow(/rows/);
    expect(() => read('aabaa/bbbbb/ccccc/ddddd/eeeee')).toThrow(/unbroken/);
    await expect(play(game, { content: 'aaaaa/bbbbb/ccccc/ddddd/eeeee' })).rejects.toThrow(
      /exactly one/,
    );
  });

  it('shares the daily puzzle and hides the answer', async () => {
    const a = await play(game, { seed: 'day' });
    const b = await play(game, { seed: 'day' });
    expect(a.state.regions).toEqual(b.state.regions);
    expect(a.state.size).toBe(8);
    expect(await a.view(0)).not.toHaveProperty('solution');
    const c = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(c.state.size).toBe(9);
  });

  it('wins with every star placed, whatever is crossed out', async () => {
    const m = await play(game, { content: PUZZLE });
    expect(await m.refused(['fill', [[0, 3]]])).toMatch(/can't go/);
    await m.move(['fill', [[EMPTY, CROSS], ...STARS.map((i): SheetFill => [i, STAR])]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('flags and fixes a cross over a star', async () => {
    const m = await play(game, { content: PUZZLE });
    await m.move(['fill', [[STARS[0], CROSS]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([STARS[0]]);
    await m.move(['hint']);
    expect(m.state.cells[STARS[0]]).toBe(STAR);
    await m.move(['hint']);
    expect(m.state.cells.filter((v) => v === STAR)).toHaveLength(2);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 3 hints');
  });
});
