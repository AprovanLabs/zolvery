import { describe, expect, it } from 'vitest';
import { chance, deriveSeed, playsLocally } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { game } from './game';
import { banked, perLevel } from './puzzles';
import bank from './puzzles.txt';
import {
  apply,
  bit,
  clashes,
  digit,
  disguise,
  type Edit,
  LEVELS,
  put,
  revert,
  search,
  unique,
} from './sudoku';

const PUZZLE = banked('easy', 0);
const SOLUTION = unique(PUZZLE)!;
const cells = Array.from({ length: 81 }, (_, i) => i);
const blanks = cells.filter((i) => PUZZLE[i] === '0');
const fixed = cells.find((i) => PUZZLE[i] !== '0')!;
const right = (i: number) => digit(SOLUTION, i);
const wrong = (i: number) => (right(i) % 9) + 1;
const start = () => play(game, { content: PUZZLE });

describe('sudoku', () => {
  it('keeps a bank of distinct puzzles', () => {
    expect(bank).toMatch(/^([0-9]{81}\n)+$/);
    const all = bank.trim().split('\n');
    expect(all.length).toBe(perLevel() * 3);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each(LEVELS)('has one solution for sampled %s puzzles', (level) => {
    for (let i = 0; i < perLevel(); i += 30) {
      expect(unique(banked(level, i), 1500)).toMatch(/^[1-9]{81}$/);
    }
  });

  it('counts solutions and spots clashes', () => {
    expect(clashes(SOLUTION).some(Boolean)).toBe(false);
    expect(search('0'.repeat(81)).found).toBe(2);
    const twice = `11${'0'.repeat(79)}`;
    expect(search(twice).found).toBe(0);
    expect(clashes(twice).slice(0, 3)).toEqual([true, true, false]);
    expect(search(PUZZLE, 2, 1).cut).toBe(true);
  });

  it('disguises a puzzle without changing its shape', async () => {
    const other = disguise(PUZZLE, chance(await deriveSeed('a')));
    expect(other).not.toBe(PUZZLE);
    expect(other.split('0').length).toBe(PUZZLE.split('0').length);
    expect(unique(other)).not.toBeNull();
  });

  it('shares the daily puzzle and varies practice', async () => {
    const a = await play(game, { seed: 'day' });
    expect((await play(game, { seed: 'day' })).state.given).toBe(a.state.given);
    expect(a.state.level).toBeNull();
    const b = await play(game, { seed: 'day', daily: false, settings: { level: 'hard' } });
    expect(b.state.level).toBe('hard');
    expect(b.state.given).not.toBe(a.state.given);
    expect(playsLocally(a.manifest)).toBe(true);
  });

  it('rejects puzzles without exactly one solution', async () => {
    await expect(play(game, { content: '123' })).rejects.toThrow(/81 digits/);
    await expect(play(game, { content: SOLUTION })).rejects.toThrow(/81 digits/);
    await expect(play(game, { content: put('0'.repeat(81), 0, 5) })).rejects.toThrow(/exactly one/);
  });

  it('refuses bad edits', async () => {
    const m = await start();
    expect(await m.refused(['fill', []])).toMatch(/Choose/);
    expect(await m.refused(['fill', 'x'])).toMatch(/Choose/);
    expect(await m.refused(['fill', [[fixed, 1, 0]]])).toMatch(/part of the puzzle/);
    expect(await m.refused(['fill', [[81, 1, 0]]])).toMatch(/no such cell/);
    expect(await m.refused(['fill', [[blanks[0], 10, 0]]])).toMatch(/1 to 9/);
    expect(await m.refused(['fill', [[blanks[0], 0, 512]]])).toMatch(/Notes/);
    expect(await m.refused(['check'])).toMatch(/first/);
    expect(m.state.grid).toBe(PUZZLE);
  });

  it('clears notes that a placed number rules out', async () => {
    const m = await start();
    const a = blanks[0];
    const b = blanks.find((i) => i !== a && Math.floor(i / 9) === Math.floor(a / 9))!;
    await m.move(['fill', [[b, 0, bit(right(a)) | bit(wrong(a))]]]);
    await m.move(['fill', [[a, right(a), 0]]]);
    expect(m.state.notes[b]).toBe(bit(wrong(a)));
    await m.move(['fill', [[a, 0, 0]]]);
    expect(m.state.grid).toBe(PUZZLE);
  });

  it('hides the solution and ranks a solve without hints', async () => {
    const m = await start();
    expect(JSON.stringify(await m.view(0))).not.toContain(SOLUTION);
    expect(await m.view(null)).not.toHaveProperty('solution');
    await m.move(['fill', blanks.map((i): Edit => [i, right(i), 0])]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(m.manifest.boards[0]).toMatchObject({ source: 'time', only: ['daily'] });
    expect(await m.entries()).toMatchObject([{ board: 'today', kind: 'time' }]);
  });

  it('marks mistakes, reveals numbers, and leaves helped solves unranked', async () => {
    const m = await start();
    const [a, b] = blanks;
    await m.move([
      'fill',
      [
        [a, wrong(a), 0],
        [b, right(b), 0],
      ],
    ]);
    await m.move(['check']);
    expect(m.state.wrong).toEqual([a]);
    expect(await m.refused(['reveal', 81])).toMatch(/no such cell/);
    await m.move(['reveal', a]);
    expect(digit(m.state.grid, a)).toBe(right(a));
    expect(m.state.wrong).toEqual([]);
    await m.autoplay();
    expect(m.result!.label).toBe('Solved with 2 hints');
    expect(await m.entries()).toEqual([]);
  });

  it('reveals the next unsolved cell after a right one', async () => {
    const m = await start();
    await m.move(['fill', [[blanks[0], right(blanks[0]), 0]]]);
    await m.move(['reveal', blanks[0]]);
    expect(digit(m.state.grid, blanks[1])).toBe(right(blanks[1]));
  });

  it('works out the edits that undo a change', () => {
    const [a, b] = blanks;
    const before = { grid: PUZZLE, notes: cells.map(() => 0), wrong: [] };
    before.notes[b] = bit(4);
    const after = apply(apply(before, [a, 4, 0]), [b, 5, 0]);
    expect(revert(before, after).reduce(apply, after)).toEqual(before);
  });

  it('finishes with the bot', async () => {
    const m = await play(game, { daily: false, settings: { level: 'hard' } });
    await m.autoplay();
    expect(m.result!.label).toBe('Solved hard Sudoku');
    expect(await m.entries()).toEqual([]);
  });
});
