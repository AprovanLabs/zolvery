import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { commonest, encode, isLetter, letterOf, numberOf, shape } from './cipher';
import { game, puzzles } from './game';

const LINE = 'The quick brown fox jumps over the lazy dog.';
const fills = (solution: number[], fixed: number[] = []) =>
  solution.flatMap((v, i): [number, number][] => (fixed.includes(i) ? [] : [[i, v]]));

describe('cryptogram', () => {
  it('keeps months of sentences', () => {
    const n = puzzles.count('medium');
    expect(n).toBeGreaterThanOrEqual(150);
    const seen = new Set<string>();
    for (let i = 0; i < n; i++) {
      const line = puzzles.get('medium', i);
      expect(line.length).toBeLessThanOrEqual(80);
      seen.add(shape(line));
      if (i % 10 === 0) encode(line);
    }
    expect(seen.size).toBe(n);
  });

  it('codes each letter as another', () => {
    const { puzzle, solution, given } = encode(`4|${LINE}`);
    const plain = LINE.toLowerCase();
    const back = [...puzzle.code]
      .map((c, i) => {
        if (!isLetter(c)) return c;
        expect(c).not.toBe(plain[i]);
        return letterOf(solution[puzzle.keys.indexOf(c)]);
      })
      .join('');
    expect(back).toBe(plain);
    expect(given.filter(Boolean)).toHaveLength(4);
    expect(given).toContain(numberOf(commonest(plain)[0]));
    expect(encode(LINE)).toEqual(encode(`3|${LINE}`));
  });

  it('refuses bad sentences', () => {
    expect(() => encode('Room 101 is open today')).toThrow(/only letters/);
    expect(() => encode('aaa bbb')).toThrow(/ten different/);
    expect(() => encode('a'.repeat(130))).toThrow(/120/);
    expect(() => encode('incomprehensibilities abound')).toThrow(/13 letters/);
  });

  it('shares one daily sentence and hides it', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.code).toBe(b.state.code);
    expect(c.state.code).not.toBe(a.state.code);
    expect(a.state.fixed).toHaveLength(3);
    expect(Object.keys(await a.view(0)).sort()).toEqual([
      'cells',
      'code',
      'fixed',
      'hints',
      'keys',
      'level',
      'wrong',
    ]);
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.fixed).toHaveLength(5);
  });

  it('moves a reused letter and keeps given ones', async () => {
    const m = await play(game, { content: LINE });
    const { solution, fixed = [] } = m.state;
    const [[i, v], [j]] = fills(solution, fixed);
    await m.move(['fill', [[i, v]]]);
    await m.move(['fill', [[j, v]]]);
    expect(m.state.cells[i]).toBe(0);
    expect(m.state.cells[j]).toBe(v);
    await m.move(['fill', [[i, solution[fixed[0]]]]]);
    expect(m.state.cells[fixed[0]]).toBe(solution[fixed[0]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([j]);
    await m.move(['hint']);
    expect(m.state.cells[j]).toBe(solution[j]);
  });

  it('ranks a solve and lets a bot finish', async () => {
    const m = await play(game, { content: LINE, daily: true });
    await m.move(['fill', fills(m.state.solution, m.state.fixed)]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    const b = await play(game, { daily: false });
    await b.autoplay();
    expect(b.result?.winners).toEqual([0]);
  });
});
