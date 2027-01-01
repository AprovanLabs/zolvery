import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game, meadows } from './game';
import { Field, grassOf, gridOf, hasty, read, search, solver, walk, write } from './meadow';

// b's straight way runs beside a's, so b follows a when a goes first.
const TEXT = 'a....A/.b...B/....../....../....../...... 12';
const REAL = meadows.get('medium', 0);

describe('tramplewise', () => {
  it('walks straight across fresh grass', () => {
    const m = read(TEXT);
    const field = new Field(m);
    expect(field.way(field.fresh(), 0)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(grassOf(m)).toBe(32);
  });

  it('bends to follow a worn path', () => {
    const m = read(TEXT);
    const alone = walk(m, [1]);
    expect(alone.ways[0]).toEqual([7, 8, 9, 10, 11]);
    const after = walk(m, [0, 1]);
    expect(after.ways[1]).toEqual([7, 1, 2, 3, 4, 10, 11]);
    expect(after.left).toBe(27);
    expect(search(new Field(m))).toEqual({ least: 5, rest: [0, 1] });
  });

  it('goes around ponds, rocks, and other homes', () => {
    const m = read('a#...A/..~.../..B.../b...../....../...... 12');
    const g = gridOf(m);
    const way = walk(m, [0]).ways[0];
    expect(way.every((i) => m.land[i] === '.')).toBe(true);
    expect(way).not.toContain(m.homes[1]);
    way.slice(1).forEach((i, k) => {
      expect(g.neighbors(way[k])).toContain(i);
    });
  });

  it('goes around animals still waiting', () => {
    const m = read('a.b..A/....../....../....B. 21');
    const field = new Field(m);
    expect(field.way(field.fresh(), 0)).not.toContain(2);
    expect(walk(m, [1, 0]).ways[1]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(() => read('ab#..A/##...B/....../....../...... 21')).toThrow(/way home/);
  });

  it('counts every order', () => {
    const m = read(meadows.get('easy', 0));
    let total = 0;
    let least = Infinity;
    const r = search(new Field(m), [], (used, _, n) => {
      total += n;
      least = Math.min(least, used);
    });
    expect(total).toBe(24);
    expect(least).toBe(r.least);
  });

  it('stores meadows and finds their answers', () => {
    const { order, ...m } = read(TEXT);
    expect(write(m, order)).toBe(TEXT);
    const { solve } = solver(`x 1\n${TEXT}\n`);
    expect(solve(m)).toEqual([0, 1]);
    expect(() => read('nope')).toThrow(/meadow/);
    expect(() => read('a#..A/b#..B/##.../...../..... 12')).toThrow(/way home/);
    expect(() => read('a...A/b..../...../..... 12')).toThrow(/one home/);
  });

  it('stores best orders that hasty ones miss', () => {
    expect(meadows.count('medium')).toBeGreaterThanOrEqual(365);
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (const k of [0, 50, 100]) {
        const m = read(meadows.get(level, k));
        const field = new Field(m);
        expect(grassOf(m) - search(field).least).toBe(m.best);
        expect(walk(m, hasty(field), field).left).toBeLessThan(m.best);
        expect(walk(m, hasty(field, true), field).left).toBeLessThan(m.best);
      }
  });

  it('ends at once on a best order', async () => {
    const m = await play(game, { content: TEXT, daily: true });
    expect(await m.view(0)).not.toHaveProperty('solution');
    expect(await m.view(0)).not.toHaveProperty('order');
    expect(await m.refused(['step', [[0, [0, 0]]]])).toMatch(/already home/);
    await m.move(['step', [[0, [0, 1]]]]);
    expect(m.result?.label).toBe('Left 27 squares of grass, the most possible');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 27 }]);
  });

  it('waits after a worse order, then shows the best', async () => {
    const r = read(REAL);
    const m = await play(game, { content: REAL, daily: true });
    await m.move(['step', [[0, hasty(new Field(r))]]]);
    expect(m.result).toBeNull();
    expect((await m.view(0)).answer).toBeUndefined();
    await m.move(['finish']);
    expect((await m.view(0)).answer).toEqual(r.order);
    expect(m.result?.label).toMatch(/^Left \d+ squares of grass$/);
  });

  it('hints toward a best order', async () => {
    const r = read(REAL);
    const m = await play(game, { content: REAL, daily: true });
    await m.move(['step', [[0, hasty(new Field(r))]]]);
    for (let k = 0; k < r.order.length && !m.result; k++) await m.move(['hint']);
    expect(walk(r, m.state.steps).left).toBe(r.best);
  });

  it('shares one meadow a day and lets a bot finish', async () => {
    const a = await play(game, { daily: true, day: '2027-01-01' });
    const b = await play(game, { daily: true, day: '2027-01-01', seed: 'x' });
    expect(a.state.starts).toEqual(b.state.starts);
    await a.autoplay();
    expect(walk(a.state, a.state.steps).left).toBe(a.state.best);
  });
});
