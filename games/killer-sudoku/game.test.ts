import { describe, expect, it } from 'vitest';
import { onlySolution, puzzleBank, type SheetFill, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { bit, clashes, noted, notesOf, read, search, turn } from './cages';
import { game } from './game';
import bank from './puzzles.txt';

const puzzles = puzzleBank(bank);
const TEXT = puzzles.get('easy', 0);
const WAY = onlySolution(search(read(TEXT)))!;
// Upright pairs inside each band let whole rows swap.
const LOOSE = 'abcdefabcdefgghhiijjkkllmmnnooppqqrr|5,7,9,5,7,9,5,6,10,11,6,4,4,8,9,10,8,3';

describe('killer sudoku', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('has one answer for %s puzzles', (level) => {
    for (let i = 0; i < puzzles.count(level); i += 50) {
      const p = read(turn(puzzles.get(level, i), 3));
      const way = onlySolution(search(p))!;
      expect(way).toHaveLength(36);
      expect(clashes(p, way).size).toBe(0);
      for (const c of p.cages) expect(c.cells.reduce((a, j) => a + way[j], 0)).toBe(c.total);
    }
  });

  it('rotates the daily puzzle and hides the answer', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.cages).toEqual(b.state.cages);
    expect(c.state.cages).not.toEqual(a.state.cages);
    const hard = await play(game, { daily: false, settings: { level: 'hard' } });
    expect(hard.state.fixed).toEqual([]);
    expect(await hard.view(0)).not.toHaveProperty('solution');
  });

  it('rejects broken and ambiguous puzzles', async () => {
    expect(() => read('abc')).toThrow(/36 letters/);
    expect(() => read(`${'a'.repeat(36)}|21`)).toThrow(/36 letters/);
    expect(turn(turn(TEXT, 3), 3)).toBe(TEXT);
    expect(read(LOOSE).cages).toHaveLength(18);
    await expect(play(game, { content: LOOSE })).rejects.toThrow(/exactly one/);
  });

  it('wins when every number is right', async () => {
    const m = await play(game, { content: TEXT });
    await m.refused(['fill', [[0, 99]]]);
    await m.move(['fill', WAY.flatMap((v, i): SheetFill[] => (m.state.cells[i] ? [] : [[i, v]]))]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('keeps notes and leaves them out of checks', async () => {
    const m = await play(game, { content: TEXT });
    const free = m.state.cells.flatMap((v, i) => (v ? [] : [i]));
    const [a, b, c] = free;
    await m.move(['fill', [[a, noted(bit(1) | bit(2))]]]);
    await m.refused(['check']);
    await m.move(['fill', [[b, (WAY[b] % 6) + 1]]]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([b]);
    await m.move(['hint']);
    expect(m.state.cells[b]).toBe(WAY[b]);
    expect(notesOf(m.state.cells[a])).toBe(bit(1) | bit(2));
    await m.move(['fill', [[c, noted(bit(6))]]]);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved with 2 hints');
  });
});
