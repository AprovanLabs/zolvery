import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, gardens } from './game';
import { ahead, greedy, read, walk } from './garden';

const sample = read(`T21..#${'.'.repeat(19)} 6 rrdl`);

describe('one leaky can', () => {
  it('blooms and floods flowers', () => {
    expect(walk(sample, [1, 2]).score).toBe(1);
    expect(walk(sample, [1, 2, 7, 6, 1])).toMatchObject({ score: 4, blooms: 2, left: 1 });
    expect(walk(sample, [1, 6, 7, 2, 3, 8, 7, 2]).score).toBe(0);
  });

  it('never steps straight back or onto rocks', () => {
    expect(ahead(sample, [])).toEqual([1]);
    expect(ahead(sample, [1])).toEqual([2, 6]);
  });

  it('keeps good gardens', () => {
    expect(gardens.count('medium')).toBe(400);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < 200; i += 40) {
        const gd = read(gardens.get(level, i), i % 8);
        gd.best.forEach((c, k) => {
          expect(ahead(gd, gd.best.slice(0, k))).toContain(c);
        });
        expect(walk(gd, gd.best).score).toBeGreaterThan(walk(gd, greedy(gd)).score);
      }
  });

  it('refuses bad moves and undoes', async () => {
    const m = await play(game);
    const [a] = ahead(m.state, []);
    expect((await m.view(0)).best).toBeNull();
    expect(await m.refused(['walk', [99]])).toMatch(/Pick/);
    expect(await m.refused(['walk', [m.state.tap]])).toMatch(/step/);
    expect(await m.refused(['walk', [-1]])).toMatch(/undo/);
    expect(await m.refused(['finish'])).toMatch(/step/);
    await m.move(['walk', [a]]);
    expect(await m.refused(['walk', [m.state.tap]])).toMatch(/step/);
    await m.move(['walk', [-1]]);
    expect(m.state.steps).toEqual([]);
  });

  it('ranks the daily garden', async () => {
    const m = await play(game, { daily: true });
    await m.move(['walk', m.state.best]);
    await m.move(['finish']);
    expect(m.result?.label).toContain('a perfect garden');
    expect((await m.view(0)).best).toEqual(m.state.best);
    expect(await m.entries()).toMatchObject([
      { board: 'today', value: walk(m.state, m.state.best).score },
    ]);
  });
});
