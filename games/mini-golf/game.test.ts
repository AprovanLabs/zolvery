import { describe, expect, it } from 'vitest';
import { inPolygon, type Point, toShot } from 'zolvery';
import { play } from 'zolvery/test';
import { away, wayAhead } from './bot';
import { COURSES, ground } from './course';
import { game } from './game';
import { MOST, type State, start, total, totals } from './round';

const from = (s: State) =>
  play<typeof game>({ ...game, setup: () => s }, { seats: s.balls.length });
const TAP = toShot(1, 0, 0.05);
/** A gentle putt from `a` into the cup of hole `h`. */
const sink = (h: number, a: Point) => {
  const c = COURSES[h].cup;
  const d = Math.hypot(c[0] - a[0], c[1] - a[1]);
  return toShot(c[0] - a[0], c[1] - a[1], ground(h).powerFor(d + 50) / 1000);
};

describe('mini golf', () => {
  it('picks holes in course order', async () => {
    const m = await play(game, { seats: 2 });
    expect(m.state.holes).toHaveLength(5);
    expect(m.state.holes).toEqual(m.state.holes.slice().sort((a, b) => a - b));
    expect((await play(game, { daily: false, settings: { holes: '9' } })).state.holes).toHaveLength(
      9,
    );
    expect(m.manifest.shared).toBe(true);
    expect(await m.refused(['putt', { x: 1, y: 1, power: 5000 }])).toMatch(/strength/);
  });

  it('has a way from every tee to its cup', () => {
    COURSES.forEach((c, h) => {
      expect(ground(h).free([], c.tee), c.name).toBe(true);
      expect(inPolygon(c.outline, c.cup[0], c.cup[1]), c.name).toBe(true);
      expect(away(h, c.tee), c.name).toBeLessThan(2000);
      expect(wayAhead(h, c.tee), c.name).not.toEqual(c.tee);
    });
  });

  it('sinks a gentle putt and skips a hard one', async () => {
    const a: Point = [660, 270];
    const hard = ground(0).roll([a], 0, toShot(1, 0, 1), { until: 0.3 });
    expect(hard.drops).toHaveLength(0);
    const s = start(1, [0, 1]);
    s.balls[0] = a;
    const m = await from(s);
    await m.move(['putt', sink(0, a)]);
    expect(m.state.cards).toEqual([[1]]);
    expect(m.state.at).toBe(1);
    expect(m.state.balls[0]).toEqual(COURSES[1].tee);
  });

  it('charges a stroke for water and replays from the same spot', async () => {
    const s = start(1, [4]);
    const m = await from(s);
    await m.move(['putt', toShot(1, 0, 0.5)]);
    expect(m.state.replays.recent[0].end).toBe('wet');
    expect(m.state.strokes).toEqual([2]);
    expect(m.state.balls[0]).toEqual(COURSES[4].tee);
  });

  it('stops counting at six strokes', async () => {
    const s = start(1, [0]);
    s.strokes[0] = MOST - 1;
    const m = await from(s);
    await m.move(['putt', TAP]);
    expect(m.state.cards).toEqual([[MOST]]);
    expect(m.result?.label).toBe('Finished in 6 strokes');
  });

  it('lets the farthest ball play and the best score tee off', async () => {
    const s = start(2, [0, 1]);
    const m = await from(s);
    await m.move(['putt', toShot(1, 0, 0.3)]);
    expect(m.turn).toEqual([1]);
    expect(totals(m.state)).toEqual([1, 0]);

    const t = start(2, [0, 1]);
    t.strokes = [2, 0];
    t.balls = [null, [660, 270]];
    t.turn = 1;
    const n = await from(t);
    await n.move(['putt', sink(0, [660, 270])]);
    expect(n.state.cards).toEqual([[2], [1]]);
    expect(n.turn).toEqual([1]);
  });

  it('gives the win to the lowest total', async () => {
    const s = start(3, [0, 1]);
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
