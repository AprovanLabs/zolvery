import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { banked, forDay, LEVELS, RUNS } from './puzzles';
import bank from './puzzles.txt';
import { deadEnd, gathered, help, legal, type Pegs, problem, replay, shift, solve } from './tower';

async function at(start: Pegs, goal = 2, daily = false) {
  const m = await play(game, { daily });
  Object.assign(m.state, { start, goal, known: solve(start, goal).path });
  return m;
}

describe('wider tower', () => {
  it('keeps a bank of distinct puzzles', () => {
    const lines = bank.trim().split('\n');
    expect(lines).toHaveLength(RUNS.hard[0] + RUNS.hard[1]);
    expect(new Set(lines.map((l) => l.slice(0, 8))).size).toBe(lines.length);
  });

  it.each(LEVELS)('stores working solutions for %s puzzles', (level) => {
    const [first, count] = RUNS[level];
    for (let i = first; i < first + count; i += 7) {
      const { start, goal, known } = banked(i);
      let pegs = start;
      for (const m of known) {
        expect(problem(pegs, m)).toBe('');
        pegs = shift(pegs, m);
      }
      expect(gathered(pegs, goal)).toBe(true);
    }
    const p = banked(first);
    expect(solve(p.start, p.goal).path).toHaveLength(p.known.length);
  });

  it('rotates the daily tower and varies practice', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    expect(a.state.start).toEqual(b.state.start);
    expect(forDay('2026-12-31')).not.toEqual(forDay('2026-12-30'));
    const easy = await play(game, { daily: false, settings: { level: 'easy' } });
    expect(easy.state.start.flat()).toHaveLength(4);
  });

  it('grows each disc it moves', async () => {
    const m = await at([[5, 2], [3], []]);
    await m.move(['shift', 1]);
    expect(replay(m.state.start, m.state.path)).toEqual([[5], [3, 3], []]);
    await m.move(['undo']);
    expect(m.state.path).toEqual([]);
    await m.move(['shift', 2]);
    await m.move(['clear']);
    expect(m.state.path).toEqual([]);
  });

  it('refuses bad moves', async () => {
    const m = await at([[4], [4], []]);
    expect(await m.refused(['shift', 1])).toMatch(/can't go on a 4/);
    expect(await m.refused(['shift', 6])).toMatch(/empty/);
    expect(await m.refused(['shift', 0])).toMatch(/two different/);
    expect(await m.refused(['shift', '2'])).toMatch(/two different/);
    expect(await m.refused(['undo'])).toMatch(/undo/);
    expect(await m.refused(['clear'])).toMatch(/undo/);
    expect(problem([[9], [], []], 1)).toMatch(/too wide/);
    expect(legal([[9], [], []])).toEqual([]);
    expect(
      deadEnd(
        [
          [8, 8],
          [8, 8],
          [9, 8],
        ],
        2,
      ),
    ).toBe(true);
    expect(deadEnd([[3], [], [5]], 2)).toBe(false);
  });

  it('wins when every disc is home', async () => {
    const m = await at([[3], [1], [6]], 2, true);
    await m.move(['shift', 2]);
    await m.move(['shift', 5]);
    expect(m.result).toEqual({ winners: [0], label: 'Solved in 2 moves' });
    expect(await m.entries()).toMatchObject([{ board: 'today' }]);
  });

  it('helps from any position', async () => {
    const start = [[8, 3], [], []];
    const known = [1, 2, 5];
    expect(help(start, 2, [], known)).toEqual([1]);
    expect(help(start, 2, [2], known)).toEqual([2, 7]);
    // Stranding the 8 leaves only a step back.
    expect(help(start, 2, [2, 1], known)).toEqual([1]);
    const m = await at(start, 2, true);
    await m.move(['hint']);
    expect(m.state.path).toHaveLength(1);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved in 3 moves with 1 hint');
    expect(await m.entries()).toEqual([]);
  });

  it('solves the daily tower at par', async () => {
    const m = await play(game, { daily: true });
    await m.autoplay('hard');
    expect(m.state.path).toHaveLength(m.state.known.length);
  });
});
