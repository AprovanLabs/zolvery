import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, sandbars } from './game';
import { ahead, g, grab, problem, read, stepsLeft, TOP, untilRise, walk, write } from './sandbar';

// Each column is one higher than the one before.
const bar = {
  heights: g.fill((_, __, c) => c + 1),
  shells: g.fill((i) => (i === 0 ? 3 : i === 1 ? 2 : 0)),
};

describe('cocklewalk', () => {
  it('keeps each shell once', () => {
    expect(walk(bar, [0, 1, 0, 1])).toMatchObject({ at: 1, taken: 3, score: 5, found: 2 });
  });

  it('raises the tide every three steps', () => {
    expect([0, 1, 2, 3].map(untilRise)).toEqual([3, 2, 1, 3]);
    expect(stepsLeft(1, 0)).toBe(3);
    expect(stepsLeft(1, 3)).toBe(0);
    expect(ahead(bar, [0, 1, 7])).toContain(6);
    expect(ahead(bar, [0, 1, 2, 1])).not.toContain(0);
    expect(problem(bar, [0, 1, 2, 1], 0)).toMatch(/tide/);
    expect(problem(bar, [0], 2)).toMatch(/beside/);
  });

  it('turns the best walk with the sandbar', () => {
    const text = write(bar, 4, [0, 1, 2]);
    for (let way = 0; way < 8; way++) {
      const t = read(text, way);
      expect(walk(t, t.best).score).toBe(5);
      expect(t.heights[t.best[2]]).toBe(3);
    }
    expect(() => read('nonsense')).toThrow();
  });

  it('keeps good sandbars', () => {
    expect(sandbars.count('medium')).toBe(400);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < 200; i += 50) {
        const b = read(sandbars.get(level, i), i % 8);
        for (let h = 1; h <= TOP; h++) expect(b.heights.filter((x) => x === h).length).toBe(6);
        const top = walk(b, b.best).score;
        expect(top).toBeGreaterThan(b.par);
        expect(top - walk(b, grab(b)).score).toBeGreaterThanOrEqual(10);
      }
  });

  it('refuses bad moves and undoes', async () => {
    const m = await play(game);
    expect((await m.view(0)).best).toBeNull();
    expect(await m.refused(['finish'])).toMatch(/start/);
    expect(await m.refused(['step', [[0, [99]]]])).toMatch(/Pick/);
    expect(await m.refused(['step', [[1, []]]])).toMatch(/no such/);
    expect(await m.refused(['step', [[0, [0, 35]]]])).toMatch(/beside/);
    await m.move(['step', [[0, [0]]]]);
    await m.move(['step', [[0, []]]]);
    expect(m.state.steps).toEqual([]);
  });

  it('ranks the daily sandbar', async () => {
    const m = await play(game, { daily: true });
    await m.move(['step', [[0, m.state.best]]]);
    expect(m.result).toBeNull();
    await m.move(['finish']);
    expect(m.result?.label).toContain('a perfect walk');
    expect((await m.view(0)).best).toEqual(m.state.best);
    expect(await m.entries()).toMatchObject([
      { board: 'today', value: walk(m.state, m.state.best).score },
    ]);
  });
});
