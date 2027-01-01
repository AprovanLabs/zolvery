import { describe, expect, it } from 'vitest';
import { puzzleBank, type Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { game } from './game';
import bank from './puzzles.txt';
import {
  AFTER,
  arrange,
  arrangement,
  BRIDGE,
  cleared,
  DROWNED,
  differ,
  forDay,
  GRASS,
  g,
  help,
  history,
  type Kind,
  moved,
  ORCHARD,
  PLAY,
  parse,
  problem,
  RIVER,
  ROAD,
  STUMPS,
  type Step,
  solve,
  solveValley,
  undoTo,
  WOODS,
  write,
} from './valley';

// A road crosses, woods grow over it, woodcutters fell some, and a river floods in.
const VALLEY = 'river:a4b4c4 cutters:b3c4 woods:b3b4c4d4 road:b3b4b5 = 4321';
const { valley, answer } = parse(VALLEY);
const puzzles = puzzleBank(bank);
const at = (steps: Step[]) => ({ ...valley, steps, solution: [answer, PLAY] as Step[] });
const after = (...kinds: Kind[]) => kinds.reduce((v, k) => AFTER[k][v], GRASS);

describe('before the orchard', () => {
  it('keeps a bank of distinct valleys with one history each', () => {
    const lines = bank.trim().split(/\n+/);
    expect(lines).toHaveLength(800);
    expect(new Set(lines.map((l) => l.split('=')[0])).size).toBe(800);
    for (const line of lines.filter((_, i) => i % 40 === 0)) {
      const p = parse(line);
      expect(solveValley(p.valley).list).toEqual([p.answer]);
    }
    expect(write(valley.events, answer)).toBe(VALLEY);
  });

  it.each<Strength>(['easy', 'medium', 'hard'])('opens %s valleys out of order', (level) => {
    for (let i = 0; i < puzzles.count(level); i++) {
      const p = parse(puzzles.get(level, i));
      expect(p.answer).toHaveLength(level === 'easy' ? 4 : 5);
      const shown = history(
        p.valley.events,
        p.answer.map((_, k) => k),
      );
      expect(differ(shown, p.valley.today).length).toBeGreaterThanOrEqual(4);
    }
  });

  it('changes each square by what is already there', () => {
    expect(after('woods', 'cutters')).toBe(STUMPS);
    expect(after('cutters', 'woods')).toBe(WOODS);
    expect(after('woods', 'cutters', 'woods')).toBe(WOODS);
    expect(after('road', 'woods')).toBe(WOODS);
    expect(after('orchard', 'woods')).toBe(ORCHARD);
    expect(after('woods', 'cutters', 'orchard')).toBe(ORCHARD);
    expect(after('orchard', 'cutters')).toBe(GRASS);
    expect(after('orchard', 'road')).toBe(ROAD);
    expect(after('road', 'orchard')).toBe(ROAD);
    expect(after('river', 'road')).toBe(BRIDGE);
    expect(after('road', 'river')).toBe(RIVER);
    expect(after('woods', 'river')).toBe(DROWNED);
    expect(after('orchard', 'river')).toBe(DROWNED);
    expect(valley.today[g.parse('b4')]).toBe(DROWNED);
    expect(valley.today[g.parse('b3')]).toBe(STUMPS);
    expect(valley.today[g.parse('d4')]).toBe(WOODS);
  });

  it('starts the week with four events and runs through the bank', () => {
    const two = (n: number) => String(n).padStart(2, '0');
    // 2027-02-01 was a Monday.
    const day = (k: number) =>
      `${2027 + Math.floor(k / 308)}-${two(2 + (Math.floor(k / 28) % 11))}-${two(1 + (k % 28))}`;
    const week = [0, 1, 2, 3, 4, 5, 6].map((k) => parse(forDay(puzzles, day(k))).answer.length);
    expect(week).toEqual([4, 4, 5, 5, 5, 5, 5]);
    const seen = new Set(Array.from({ length: 308 }, (_, k) => forDay(puzzles, day(k))));
    expect(seen.size).toBe(308);
  });

  it('refuses valleys and orders that make no sense', async () => {
    expect(() => parse('hello')).toThrow(/Write events/);
    expect(() => parse('fire:a1 road:a1 river:a1 = 123')).toThrow(/Write events/);
    expect(() => parse('woods:a1a1 road:a1 river:a1 = 123')).toThrow(/twice/);
    expect(() => parse('woods:a1 road:a1 = 12')).toThrow(/3 to 5/);
    expect(() => parse('woods:a1 woods:a2 road:a1 = 123')).toThrow(/once/);
    expect(() => parse('woods:a1 road:a1 river:a1 = 113')).toThrow(/Write events/);
    await expect(play(game, { content: 'woods:a1 road:b1 river:c1 = 123' })).rejects.toThrow(
      /one solution/,
    );
    expect(problem(at([]), [1, 0, 2, 3])).toBe('');
    expect(problem(at([]), [1, 1, 2, 3])).toMatch(/once/);
    expect(problem(at([]), 'go' as Step)).toMatch(/once/);
    expect(problem(at([PLAY]), [1, 0, 2, 3])).toMatch(/Go back/);
    expect(problem(at([]), [3, 0, 1, 2, 1])).toMatch(/settled/);
    expect(problem(at([[3, 0, 1, 2, 1]]), [0, 3, 1, 2, 1])).toMatch(/settled/);
  });

  it('wins only once the right history is played', async () => {
    const m = await play(game, { content: VALLEY });
    expect(await m.view(0)).not.toHaveProperty('solution');
    await m.move(['step', [[0, [PLAY]]]]);
    expect(m.result).toBeFalsy();
    expect(await m.refused(['step', [[1, [answer]]]])).toMatch(/Go back/);
    await m.move(['step', [[0, [answer]]]]);
    expect(m.result).toBeFalsy();
    await m.move(['step', [[1, [PLAY]]]]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('keeps what hints settled through undo and clear', async () => {
    expect(moved([0, 1, 2, 3], 3, 0)).toEqual([3, 0, 1, 2]);
    expect(undoTo(at([]))).toBe(-1);
    const hinted = help(at([PLAY]));
    expect(hinted).toEqual([[3, 0, 1, 2, 1]]);
    expect(undoTo(at(hinted))).toBe(-1);
    const next = arrange(at([...hinted, PLAY]), [3, 1, 0, 2]);
    expect(next).toEqual([...hinted, [3, 1, 0, 2, 1]]);
    expect(problem(at(hinted), next[1])).toBe('');
    expect(undoTo(at(next))).toBe(1);
    expect(undoTo(at([...next, PLAY]))).toBe(2);
    expect(cleared(at(next))).toEqual([3, 0, 1, 2]);
    expect(arrangement(at(help(at([[3, 1, 2, 0, 1]]))))).toEqual({ order: answer, sure: 4 });
    expect(help(at([answer]))).toEqual([answer, PLAY]);

    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    expect(a.state.today).toEqual(b.state.today);
    expect(solve(a.state)).toEqual(a.state.solution);
    await a.move(['hint']);
    expect(a.state.steps).toHaveLength(1);
    await a.autoplay();
    expect(a.result?.label).toBe('Solved with 1 hint');
    expect(await a.entries()).toEqual([]);
  });
});
