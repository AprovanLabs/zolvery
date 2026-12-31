import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import { game } from './game';
import { area, BANDS, filled, length, points, type Round, scatter, type Task } from './tasks';

describe('judge by eye', () => {
  it('deals an angle, a half, a count, and one more', async () => {
    const seen = new Set<Task>();
    for (let i = 0; i < 24; i++) {
      const { rounds } = (await play(game, { seed: `s${i}` })).state;
      const tasks = rounds.map((r) => r.task);
      expect(tasks).toEqual(expect.arrayContaining(['hinge', 'pour', 'flock']));
      expect(new Set(tasks).size).toBe(4);
      for (const r of rounds) {
        seen.add(r.task);
        expect(r.answer).toBeGreaterThan(r.min);
        expect(r.answer).toBeLessThan(r.max);
        expect(points(r, r.answer)).toBe(5);
        expect(points(r, r.start)).toBeLessThanOrEqual(1);
        for (const [x, y] of r.pts) {
          expect(x).toBeGreaterThan(5);
          expect(x).toBeLessThan(315);
          if (r.task !== 'balance') {
            expect(y).toBeGreaterThan(0);
            expect(y).toBeLessThan(r.task === 'size' ? 165 : 300);
          }
        }
      }
    }
    expect(seen.size).toBe(Object.keys(BANDS).length);
  });

  it('measures shapes', () => {
    const box: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    expect(area(box)).toBe(100);
    expect(filled(box, 7)).toBeCloseTo(0.3);
    expect(length(box)).toBe(30);
    expect(scatter(20, 5, 280, 130, 14).slice(0, 10)).toEqual(scatter(10, 5, 280, 130, 14));
    expect(scatter(90, 5, 280, 130, 14)).toHaveLength(90);
  });

  it('steps points down with the miss', () => {
    const r = { task: 'hinge', answer: 60 } as Round;
    expect([60, 63, 66, 70, 75, 82, 83].map((g) => points(r, g))).toEqual([5, 5, 4, 3, 2, 1, 0]);
  });

  it('plays four rounds and ranks the daily', async () => {
    const m = await play(game, { daily: true });
    expect(await m.view(0)).not.toHaveProperty('rounds');
    expect(await m.refused(['next'])).toMatch(/guess first/);
    expect(await m.refused(['guess', 9999])).toMatch(/guess/);
    expect(await m.refused(['guess', 'x'])).toMatch(/guess/);
    for (let i = 0; i < 4; i++) {
      await m.move(['guess', m.state.rounds[i].answer]);
      if (i < 3) {
        expect(await m.refused(['guess', m.state.rounds[i].answer])).toMatch(/over/);
        await m.move(['next']);
      }
    }
    expect(m.result?.label).toBe('20 of 20 (5 · 5 · 5 · 5)');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 20 }]);
  });
});
