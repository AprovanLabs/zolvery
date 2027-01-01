import { describe, expect, it } from 'vitest';
import { distanceToPath } from 'zolvery';
import { play } from 'zolvery/test';
import { game, maps } from './game';
import { across, groundOf, ways } from './land';
import { between, greedy, open, problem, read, walk, write } from './walk';

describe('back for supper', () => {
  it('keeps good maps', () => {
    expect(maps.count('medium')).toBe(400);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < maps.count(level); i += 20) {
        const text = maps.get(level, i);
        const { best, ...d } = read(text);
        expect(write(d, best)).toBe(text);
        expect(best.length).toBeGreaterThanOrEqual(4);
        expect(best.length).toBeLessThanOrEqual(5);
        best.forEach((s, k) => {
          expect(problem(d, best.slice(0, k), s)).toBe('');
        });
        expect(open(d, []).length).toBe(8);
        expect(walk(d, greedy(d)).score).toBeLessThanOrEqual(walk(d, best).score * 0.8);
      }
  });

  it('draws ways across the river over a bridge', () => {
    for (let i = 0; i < 8; i++) {
      const d = read(maps.get('medium', i * 50), i);
      const g = groundOf(d.land);
      const way = ways(g, d.stops);
      for (let s = 1; s < d.stops.length; s++) {
        const w = way(0, s);
        expect([w[0], w[w.length - 1]]).toEqual([d.stops[0], d.stops[s]]);
        if (across(g, d.stops[0], d.stops[s]))
          expect(Math.min(...g.bridges.map((b) => distanceToPath(b.at, w, false)))).toBeLessThan(2);
      }
    }
  });

  it('refuses bad moves and undoes', async () => {
    const m = await play(game);
    const [a, b] = m.state.best;
    expect((await m.view(0)).best).toBeNull();
    expect(await m.refused(['step', [[0, [0]]]])).toMatch(/Pick/);
    expect(await m.refused(['step', [[0, [9]]]])).toMatch(/Pick/);
    expect(await m.refused(['step', [[1, []]]])).toMatch(/stop/);
    expect(await m.refused(['finish'])).toMatch(/Visit/);
    await m.move(['step', [[0, [a, b]]]]);
    expect(await m.refused(['step', [[2, [a]]]])).toMatch(/already/);
    await m.move(['step', [[1, []]]]);
    expect(m.state.steps).toEqual([a]);
    expect(walk(m.state, m.state.steps).left).toBe(m.state.daylight - between(m.state, 0, a));
  });

  it('keeps enough daylight to get home', () => {
    const { best, ...d } = read(maps.get('medium', 0));
    const short = { ...d, daylight: between(d, 0, best[0]) * 2 - 1 };
    expect(problem(short, [], best[0])).toMatch(/Too far/);
    expect(problem({ ...short, daylight: short.daylight + 1 }, [], best[0])).toBe('');
  });

  it('ranks the daily walk', async () => {
    const m = await play(game, { daily: true });
    await m.move(['step', [[0, m.state.best]]]);
    await m.move(['finish']);
    expect(m.result?.label).toContain('a perfect walk');
    expect((await m.view(0)).best).toEqual(m.state.best);
    expect(await m.entries()).toMatchObject([
      { board: 'today', value: walk(m.state, m.state.best).score },
    ]);
  });
});
