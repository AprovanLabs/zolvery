import { describe, expect, it } from 'vitest';
import { play } from 'zolvery/test';
import {
  choices,
  H,
  isFinish,
  land,
  mirror,
  problem,
  reach,
  readCourse,
  search,
  solver,
  spotAfter,
  W,
  writeCourse,
} from './course';
import { courses, game } from './game';

const at = (r: number, c: number) => r * W + c;
const field = (walls: number[] = []) =>
  Array.from({ length: W * H }, (_, i) => (walls.includes(i) ? '#' : '.')).join('');
const START = at(H - 1, 5);
// Straight up an open field: 1, 2, 3, 4, 4.
const RUN = [13, 11, 8, 4, 0].map((r) => at(r, 5));
const OPEN = writeCourse(field(), START, RUN);
const SLOW = [13, 11, 9, 6, 3, 0].map((r) => at(r, 5));

describe('nine dots ahead', () => {
  it('offers the dots around the last move repeated', () => {
    const map = field();
    expect(reach(map, spotAfter(START, []))).toHaveLength(5);
    const s = spotAfter(START, [at(12, 5)]);
    expect(s).toEqual({ at: at(12, 5), dr: -2, dc: 0 });
    expect(choices(map, s)).toHaveLength(9);
    expect(reach(map, s)).toContain(at(9, 4));
    expect(reach(map, s)).toContain(at(11, 6));
    expect(reach(map, s)).not.toContain(at(8, 5));
  });

  it('keeps the whole move on the road', () => {
    expect(land(field([at(12, 5)]), START, -3, 0)).toBe(-1);
    expect(land(field([at(13, 5)]), START, -1, 1)).toBe(-1);
    expect(land(field(), START, 0, 0)).toBe(-1);
    expect(land(field(), START, -5, 0)).toBe(-1);
    expect(land(field(), at(2, 5), -4, 2)).toBe(at(0, 6));
  });

  it('refuses moves out of reach', () => {
    const c = { map: field(), start: START };
    expect(problem(c, [], at(13, 5))).toBe('');
    expect(problem(c, [], at(10, 5))).toMatch(/reach/);
    expect(problem(c, [], 999)).toMatch(/dot/);
    expect(problem(c, RUN, at(0, 4))).toMatch(/crossed/);
  });

  it('stores and mirrors courses', () => {
    const text = courses.get('medium', 0);
    const c = readCourse(text);
    expect(writeCourse(c.map, c.start, c.run)).toBe(text);
    expect(mirror(mirror(text))).toBe(text);
    expect(() => readCourse('nope')).toThrow(/course/);
    expect(() => readCourse(writeCourse(field(), START, [at(13, 5)]))).toThrow(/top row/);
    const { solve } = solver(`${text}\n`);
    const { run, ...plain } = c;
    expect(solve(plain)).toEqual(run);
    const { run: other, ...flipped } = readCourse(mirror(text));
    expect(solve(flipped)).toEqual(other);
  });

  it('stores shortest runs', () => {
    expect(courses.count('medium')).toBeGreaterThanOrEqual(365);
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const c = readCourse(courses.get(level, 3));
      expect(search(c.map, spotAfter(c.start, [])).run).toHaveLength(c.par);
    }
  });

  it('ends at once on a perfect run', async () => {
    const m = await play(game, { content: OPEN, daily: true });
    expect(await m.view(0)).not.toHaveProperty('solution');
    await m.move(['step', [[0, RUN]]]);
    expect(m.result?.label).toBe('Finished in 5 moves, a perfect run');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 5 }]);
  });

  it('waits after a longer run', async () => {
    const m = await play(game, { content: OPEN, daily: true });
    await m.move(['step', [[0, SLOW]]]);
    expect(m.result).toBeNull();
    await m.move(['finish']);
    expect(m.result?.label).toBe('Finished in 6 moves');
    expect(await m.entries()).toMatchObject([{ board: 'today', value: 6 }]);
  });

  it('hints from where the player is', async () => {
    const m = await play(game, { content: OPEN, daily: true });
    await m.move(['step', [[0, [at(13, 6)]]]]);
    await m.move(['hint']);
    expect(m.state.steps[0]).toBe(at(13, 6));
    expect(m.state.steps).toHaveLength(2);
    await m.move(['step', [[0, SLOW.slice(0, 4)]]]);
    await m.move(['hint']);
    expect(m.state.steps).toEqual(RUN.slice(0, 3));
  });

  it('shares one course a day and lets a bot finish', async () => {
    const a = await play(game, { daily: true, day: '2026-12-30' });
    const b = await play(game, { daily: true, day: '2026-12-30', seed: 'x' });
    expect(a.state.map).toBe(b.state.map);
    await a.autoplay();
    expect(isFinish(a.state.steps[a.state.steps.length - 1])).toBe(true);
  });
});
