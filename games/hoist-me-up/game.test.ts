import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, puzzles } from './game';
import { complete, reaches, read, strained } from './towers';

// 0 bear (3 tall, holds 3), 6 dog (2, 1), 11 mouse (1, 0)
describe('hoist me up', () => {
  it('checks height, strength, and owner', () => {
    expect(reaches({ height: 6, owner: -1 }, [0, 6, 11])).toBe(true);
    expect(reaches({ height: 5, owner: -1 }, [0, 6, 11])).toBe(false);
    expect(reaches({ height: 6, owner: 6 }, [0, 6, 11])).toBe(false);
    expect(strained([6, 0, 11])).toBe(6);
    expect(strained([11, 6])).toBe(11);
  });

  it('keeps solvable puzzles', () => {
    expect(puzzles.count('medium')).toBe(400);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < 200; i += 10) {
        const p = read(puzzles.get(level, i));
        expect(complete(p, p.answer)).toBe(true);
      }
  });

  it('refuses bad moves', async () => {
    const m = await play(game);
    expect(await m.refused(['stack', [[99, 0]]])).toMatch(/animal/);
    expect(await m.refused(['stack', [[m.state.cast[0], 7]]])).toMatch(/tower/);
    expect(await m.refused(['stack', 'x'])).toMatch(/animal/);
  });

  it('ranks a daily solve', async () => {
    const m = await play(game, { daily: true });
    const edits = m.state.answer.flatMap((t, i) => t.map((a): [number, number] => [a, i]));
    await m.move(['stack', edits]);
    expect(m.result).toEqual({ winners: [0], label: 'Every snack reached' });
    expect(await m.entries()).toHaveLength(1);
  });

  it('solves with hints, off the board', async () => {
    const m = await play(game, { daily: true });
    for (let i = 0; i < 3; i++) await m.move(['hint']);
    expect(m.result?.label).toBe('Every snack reached with 3 hints');
    expect(await m.entries()).toHaveLength(0);
  });
});
