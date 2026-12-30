import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { boardOf, decode, gemCells, help, parse, SIZES, spell, trace } from './gems';
import bank from './puzzles.txt';
import { load, puzzles, solve, words } from './words';

// c a r / t o n e / s i l p m / a d g u / b e r
const LETTERS = 'cartonesilpmadguber';
const GEMS = '......55....4....5.';
const BOARD = `${LETTERS} ${GEMS}`;
const STONE = decode('73456');
const BAIT = decode('gc83');
const BADGE = decode('gcdeh');
const SOLVED = `${BOARD} 73456 gc83 gcdeh`;
const step = (...paths: number[][]): ['step', [number, number[][]][]] => ['step', [[0, paths]]];

describe('gemcount', () => {
  it('keeps a bank of valid boards', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    for (let i = 0; i < lines.length; i += 25) parse(words, lines[i]);
    expect(load(puzzles.get('easy', 0)).letters).toHaveLength(SIZES[0]);
    expect(load(puzzles.get('medium', 0)).letters).toHaveLength(SIZES[1]);
    expect(load(puzzles.get('hard', 0)).letters).toHaveLength(SIZES[2]);
    for (const n of SIZES) {
      const b = boardOf(n)!;
      expect(b.near.every((near) => near.length >= 3)).toBe(true);
    }
  });

  it('finds solutions for stored and new boards', () => {
    const known = load(puzzles.get('hard', 3));
    expect(solve({ ...known })).toEqual(solve(known));
    const first = load(puzzles.get('easy', 0));
    expect(solve({ ...first })).toEqual(solve(first));
    const own = load(BOARD);
    expect(own.par).toBeGreaterThan(0);
    expect(solve(own)).toHaveLength(own.par);
  });

  it('shares one daily board and hides its solution', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    const c = await play(game, { daily: true, day: '2026-12-31' });
    expect(a.state.letters).toBe(b.state.letters);
    expect(c.state.letters).not.toBe(a.state.letters);
    expect(Object.keys(await a.view(0)).sort()).toEqual([
      'gems',
      'hints',
      'letters',
      'level',
      'par',
      'steps',
    ]);
  });

  it('refuses bad words and boards', async () => {
    const m = await play(game, { content: SOLVED });
    expect(await m.refused(step([0, 1, 2]))).toMatch(/four letters/);
    expect(await m.refused(step([0, 1, 2, 6, 5, 4, 3, 7]))).toMatch(/seven/);
    expect(await m.refused(step([0, 1, 0, 1]))).toMatch(/once/);
    expect(await m.refused(step([0, 18, 1, 2]))).toMatch(/touch/);
    expect(await m.refused(step([0, 1, 2, 99]))).toMatch(/no such/);
    expect(await m.refused(step([2, 1, 0, 3]))).toMatch(/word list/);
    expect(await m.refused(step(decode('0489')))).toMatch(/misses/);
    expect(await m.refused(step(decode('0456')))).toMatch(/needs 5/);
    expect(await m.refused(step(STONE, STONE))).toMatch(/gems you have/);
    await expect(play(game, { content: 'abc ...' })).rejects.toThrow(/letters/);
    await expect(play(game, { content: `${BOARD} 73456` })).rejects.toThrow(/behind/);
    await expect(play(game, { content: `${LETTERS} ${'.'.repeat(19)}` })).rejects.toThrow(/gems/);
  });

  it('hints with the word that collects the most', () => {
    const p = { letters: LETTERS, gems: GEMS, par: 3, solution: [BAIT, STONE, BADGE] };
    expect(help({ ...p, steps: [] })).toEqual([STONE]);
    const glide = decode('e98dh');
    expect(help({ ...p, steps: [STONE, glide] })).toEqual([STONE, glide, BAIT]);
  });

  it('traces typed words through gems', () => {
    const s = { letters: LETTERS, gems: GEMS, par: 3, steps: [] };
    expect(spell(LETTERS, trace(s, 'stone')!)).toBe('stone');
    expect(trace(s, 'stone')).toEqual(STONE);
    expect(trace(s, 'quiz')).toBeNull();
  });

  it('wins once every gem is collected', async () => {
    expect(gemCells(GEMS)).toHaveLength(4);
    const m = await play(game, { content: SOLVED });
    await m.move(step(decode('e98dh'), decode('7c89'), STONE));
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
    const h = await play(game, { daily: true });
    await h.move(['hint']);
    await h.autoplay();
    expect(h.result?.winners).toEqual([0]);
    expect(await h.entries()).toHaveLength(0);
  });
});
