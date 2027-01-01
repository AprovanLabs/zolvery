import { describe, expect, it } from 'vitest';
import { inPolygon, loopGap, type Point, reachFrom, toShot } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { away, wayAhead } from './bot';
import { COURSES, type Course, ground, H, reachOf, W } from './course';
import { game } from './game';
import { makeCourse } from './make';
import { MOST, type State, start, total, totals } from './round';

const from = (s: State) =>
  play<typeof game>({ ...game, setup: () => s }, { seats: s.balls.length });
const TAP = toShot(1, 0, 0.05);
/** A gentle putt from `a` into the cup of hole `h`. */
const sink = (h: number, a: Point) => {
  const c = COURSES[h].cup;
  const d = Math.hypot(c[0] - a[0], c[1] - a[1]);
  return toShot(c[0] - a[0], c[1] - a[1], ground(COURSES[h]).powerFor(d + 50) / 1000);
};

describe('mini golf', () => {
  it('makes a new course each round, easiest first', async () => {
    const m = await play(game, { seats: 2, seed: 'a' });
    const pars = m.state.holes.map((h) => h.par);
    expect(pars).toHaveLength(5);
    expect(pars).toEqual(pars.slice().sort((a, b) => a - b));
    expect(m.state.balls[0]).toEqual(m.state.holes[0].tee);
    const other = await play(game, { seats: 2, seed: 'b' });
    expect(other.state.holes).not.toEqual(m.state.holes);
    expect((await play(game, { daily: false, settings: { holes: '9' } })).state.holes).toHaveLength(
      9,
    );
    expect(m.manifest.shared).toBe(true);
    expect(await m.refused(['putt', { x: 1, y: 1, power: 5000 }])).toMatch(/strength/);
  });

  it('shares one course a day', async () => {
    const a = await play(game, { seed: 'day', daily: true });
    const b = await play(game, { seed: 'day', daily: true });
    expect(a.state.holes).toHaveLength(5);
    expect(b.state.holes).toEqual(a.state.holes);
  });

  it('offers the classic holes in course order', async () => {
    const m = await play(game, { daily: false, settings: { holes: '9', course: 'classic' } });
    expect(m.state.holes.map((h) => h.name)).toEqual(COURSES.map((c) => c.name));
  });

  const reaches = (c: Course) => {
    expect(ground(c).free([], c.tee), c.name).toBe(true);
    expect(inPolygon(c.outline, c.cup[0], c.cup[1]), c.name).toBe(true);
    expect(away(c, c.tee), c.name).toBeLessThan(2000);
    expect(wayAhead(c, c.tee), c.name).not.toEqual(c.tee);
  };

  it('has a way from every classic tee to its cup', () => {
    COURSES.forEach(reaches);
  });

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

  it('sinks a gentle putt and skips a hard one', async () => {
    const a: Point = [660, 270];
    const hard = ground(COURSES[0]).roll([a], 0, toShot(1, 0, 1), { until: 0.3 });
    expect(hard.drops).toHaveLength(0);
    const s = start(1, COURSES.slice(0, 2));
    s.balls[0] = a;
    const m = await from(s);
    await m.move(['putt', sink(0, a)]);
    expect(m.state.cards).toEqual([[1]]);
    expect(m.state.at).toBe(1);
    expect(m.state.balls[0]).toEqual(COURSES[1].tee);
  });

  it('charges a stroke for water and replays from the same spot', async () => {
    const s = start(1, [COURSES[4]]);
    const m = await from(s);
    await m.move(['putt', toShot(1, 0, 0.5)]);
    expect(m.state.replays.recent[0].end).toBe('wet');
    expect(m.state.strokes).toEqual([2]);
    expect(m.state.balls[0]).toEqual(COURSES[4].tee);
  });

  it('stops counting at six strokes', async () => {
    const s = start(1, [COURSES[0]]);
    s.strokes[0] = MOST - 1;
    const m = await from(s);
    await m.move(['putt', TAP]);
    expect(m.state.cards).toEqual([[MOST]]);
    expect(m.result?.label).toBe('Finished in 6 strokes');
  });

  it('lets the farthest ball play and the best score tee off', async () => {
    const s = start(2, COURSES.slice(0, 2));
    const m = await from(s);
    await m.move(['putt', toShot(1, 0, 0.3)]);
    expect(m.turn).toEqual([1]);
    expect(totals(m.state)).toEqual([1, 0]);

    const t = start(2, COURSES.slice(0, 2));
    t.strokes = [2, 0];
    t.balls = [null, [660, 270]];
    t.turn = 1;
    const n = await from(t);
    await n.move(['putt', sink(0, [660, 270])]);
    expect(n.state.cards).toEqual([[2], [1]]);
    expect(n.turn).toEqual([1]);
  });

  it('gives the win to the lowest total', async () => {
    const s = start(3, COURSES.slice(0, 2));
    s.at = 1;
    s.cards = [[3], [2], [2]];
    s.strokes = [2, 2, 0];
    s.balls = [null, null, [740, 200]];
    s.turn = 2;
    const m = await from(s);
    await m.move(['putt', sink(1, [740, 200])]);
    expect(m.result?.winners).toEqual([2]);
  });

  it('finishes a round between computers', async () => {
    const m = await play(game, { seats: 2, settings: { holes: '3' } });
    await m.autoplay('medium', 40);
    for (const c of m.state.cards) expect(total(c)).toBeLessThanOrEqual(18);
  });
});
