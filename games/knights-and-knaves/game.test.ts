import { describe, expect, it } from 'vitest';
import { puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { answers, KNAVE, KNIGHT, type Mark, NAMES, read, say, spell } from './claims';
import { game } from './game';
import bank from './puzzles.txt';

// 0 says 1 is a knave. 1 says all are knights. 2 says 1 is a knave.
const COURT = 'v1,a,v1';
const marks = (cells: number[]) => cells.map((v, i): Mark => [i, v]);

describe('knights and knaves', () => {
  it.each<[Strength, number]>([
    ['easy', 3],
    ['medium', 4],
    ['hard', 5],
  ])('has one answer for %s puzzles', (level, n) => {
    const puzzles = puzzleBank(bank);
    for (let i = 0; i < puzzles.count(level); i += 10) {
      const claims = read(puzzles.get(level, i));
      expect(claims).toHaveLength(n);
      expect(spell(claims)).toBe(puzzles.get(level, i));
      expect(answers(claims)).toHaveLength(1);
      for (const c of claims)
        expect(say(c, NAMES.slice(0, n), i % 20 === 0)).toMatch(/^[A-Z].*\.$/);
    }
  });

  it('words statements', () => {
    const names = ['Ada', 'Bram', 'Cleo'];
    expect(say({ kind: 'e', a: 1, b: 0 }, names)).toBe('Exactly one of us is a knight.');
    expect(say({ kind: 'e', a: 1, b: 0 }, names, true)).toBe('Exactly two of us are knaves.');
    expect(say({ kind: 'x', a: 1, b: 0 }, names)).toBe('At most one of us is a knight.');
  });

  it('rejects broken and ambiguous puzzles', async () => {
    expect(() => read('k1')).toThrow(/3 to 6/);
    expect(() => read('k0,k1,k2')).toThrow(/fit/);
    expect(() => read('z,k1,k2')).toThrow(/not a statement/);
    await expect(play(game, { content: 'k1,k0,v0' })).rejects.toThrow(/exactly one/);
  });

  it('accepts the right answer', async () => {
    const m = await play(game, { content: COURT });
    expect(m.state.solution).toEqual([KNIGHT, KNAVE, KNIGHT]);
    expect(await m.view(0)).not.toHaveProperty('solution');
    expect(await m.refused(['answer'])).toMatch(/everyone/);
    await m.refused(['mark', [[0, 7]]]);
    await m.move(['mark', marks(m.state.solution)]);
    expect(m.result).toBeNull();
    await m.move(['answer']);
    expect(m.result).toEqual({ winners: [0], label: 'Solved on the first try' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('allows three tries', async () => {
    const m = await play(game, { content: COURT });
    await m.move(['mark', marks([KNAVE, KNAVE, KNAVE])]);
    await m.move(['answer']);
    expect(m.state.misses).toBe(1);
    await m.move(['answer']);
    await m.move(['answer']);
    expect(m.result).toEqual({ winners: [], label: 'Out of tries' });
    expect(m.state.cells).toEqual(m.state.solution);
  });

  it('shares the daily puzzle', async () => {
    const a = await play(game, { daily: true, day: '2026-12-31' });
    const b = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.names).toEqual(b.state.names);
    expect(a.state.claims).toHaveLength(4);
    await a.autoplay();
    expect(a.result?.winners).toEqual([0]);
  });
});
