import { expect, it } from 'vitest';
import { inPolygon, loopGap, reachFrom } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { away, wayAhead } from '../../games/mini-golf/bot';
import { COURSES, type Course, ground, H, reachOf, W } from '../../games/mini-golf/course';
import { makeCourse } from '../../games/mini-golf/make';

const reaches = (c: Course) => {
  expect(ground(c).free([], c.tee), c.name).toBe(true);
  expect(inPolygon(c.outline, c.cup[0], c.cup[1]), c.name).toBe(true);
  expect(away(c, c.tee), c.name).toBeLessThan(2000);
  expect(wayAhead(c, c.tee), c.name).not.toEqual(c.tee);
};

it('makes varied holes with a dry way to the cup', () => {
  let made = 0;
  for (let i = 1; i <= 12; i++) {
    const holes = makeCourse(chance(i.toString(16).padStart(64, '0')), 9);
    expect(new Set(holes.map((h) => h.name)).size).toBe(9);
    for (const c of holes) {
      if (COURSES.includes(c)) continue;
      made++;
      reaches(c);
      expect(loopGap(c.outline, 0), c.name).toBeGreaterThan(0);
      expect(c.outline.every(([x, y]) => x > 0 && y > 0 && x < W && y < H)).toBe(true);
      expect(reachFrom(reachOf(c, 20, true), c.tee).has(c.cup, 30), c.name).toBe(true);
      expect(c.par).toBeGreaterThanOrEqual(2);
      expect(c.par).toBeLessThanOrEqual(4);
    }
  }
  expect(made).toBeGreaterThan(100);
});
