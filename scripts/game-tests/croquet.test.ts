import { describe, expect, it } from 'vitest';
import { type Point, type Random, type Strength, toShot } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose } from '../../games/croquet/bot';
import { game } from '../../games/croquet/game';
import { FALLBACK, makeGarden, ROW } from '../../games/croquet/garden';
import {
  COURSES,
  type CourseId,
  courseOf,
  dist,
  frontOf,
  goalOf,
  INSET,
  LONGEST_RUN,
  R,
  type State,
  start,
  strike,
  W,
} from '../../games/croquet/lawn';
import type { Garden } from '../../games/croquet/plan';

const seeded = (n: number): Random => chance((n * 7919).toString(16).padStart(64, '0'));

function match(course: CourseId, levels: Strength[], seed: number) {
  const random = seeded(seed);
  const s = start(course, levels.length, random);
  while (!s.over) strike(s, choose(s, levels[s.turn], random));
  return s;
}

/** Share of matches the stronger level wins, taking turns to start. */
function edge(strong: Strength, weak: Strength, n: number) {
  let won = 0;
  for (let i = 0; i < n; i++) {
    const seat = i % 2;
    const s = match('full', seat ? [weak, strong] : [strong, weak], i + 1);
    if (s.winners.length === 1 && s.winners[0] === seat) won++;
  }
  return won / n;
}

it('plays better on harder levels', () => {
  expect(edge('medium', 'easy', 30)).toBeGreaterThan(0.65);
  expect(edge('hard', 'medium', 60)).toBeGreaterThan(0.55);
});

it('finishes most matches at the stake on every course', () => {
  for (const course of ['short', 'full', 'long'] as CourseId[]) {
    let home = 0;
    for (let i = 0; i < 8; i++) {
      const s = match(course, i % 2 ? ['medium', 'medium'] : ['easy', 'medium', 'hard', 'easy'], i);
      if (Math.max(...s.scores) === goalOf(COURSES[course])) home++;
    }
    expect(home).toBeGreaterThanOrEqual(7);
  }
});

function gardenMatch(course: CourseId, levels: Strength[], seed: number) {
  const random = seeded(seed + 500);
  const s = start(course, levels.length, random, true);
  const { map } = courseOf(s).garden!;
  let stuck = 0;
  while (!s.over) {
    strike(s, choose(s, levels[s.turn], random));
    for (const p of s.spots) if (map.room(p![0], p![1]) < R - 2) stuck++;
  }
  return { s, stuck };
}

it('lays out fair gardens', () => {
  let fallbacks = 0;
  let banks = 0;
  const check = (course: CourseId, garden: Garden) => {
    const c = courseOf({ course, garden });
    const { map, slopes } = c.garden!;
    expect(c.hoops).toHaveLength(course === 'short' ? 4 : 6);
    expect(map.solids.length).toBeGreaterThanOrEqual(3);
    expect(slopes.slopes.length).toBeGreaterThanOrEqual(2);
    expect(map.joined()).toBe(true);
    const row = [0, 1, 2, 3].map((k): Point => [c.tee[0], c.tee[1] + (k - 1.5) * ROW]);
    const h0 = c.route[0];
    row.forEach((p, k) => {
      expect(c.lawn.free(row, p, k)).toBe(true);
      expect(slopes.crosses(p, [h0.x, h0.y])).toBe(false);
      expect(c.lawn.clear(row, p, [h0.x, h0.y], [0, 1, 2, 3])).toBe(true);
    });
    c.route.forEach((h, i) => {
      const front = frontOf(h, 100);
      expect(c.lawn.clear([], front, [h.x, h.y])).toBe(true);
      expect(c.lawn.free([], [h.x + h.way * 70, h.y])).toBe(true);
      expect(slopes.crosses(frontOf(h, 80), [h.x, h.y])).toBe(false);
      const from = { x: h.x + h.way * 70, y: h.y };
      const next = c.route[i + 1];
      const to = next ? frontOf(next, 100) : c.stake;
      expect(map.route(from, { x: to[0], y: to[1] }).far).toBeLessThan(1100);
    });
    return c;
  };
  check('short', FALLBACK[4]);
  check('long', FALLBACK[6]);
  for (const course of ['short', 'full', 'long'] as CourseId[])
    for (let i = 0; i < 40; i++) {
      const g = makeGarden(course === 'short' ? 4 : 6, seeded(i + 1), course === 'long');
      if (g === FALLBACK[4] || g === FALLBACK[6]) fallbacks++;
      const c = check(course, g);
      if (course !== 'full' || i >= 20) continue;
      const { map, slopes } = c.garden!;
      const found = c.route.some((h, k) => {
        const next = c.route[k + 1];
        const a: Point = [h.x + h.way * 70, h.y];
        const b = next ? frontOf(next) : c.stake;
        return (
          !map.clear(a[0], a[1], b[0], b[1], R) &&
          slopes.bank(c.lawn, a, b, { carry: 60, tries: 3 }).miss < 2 * R
        );
      });
      if (found) banks++;
    }
  expect(fallbacks).toBeLessThanOrEqual(2);
  expect(banks).toBeGreaterThanOrEqual(3);
});

it('finishes garden matches at the stake', () => {
  for (const course of ['short', 'full', 'long'] as CourseId[]) {
    let home = 0;
    for (let i = 0; i < 8; i++) {
      const { s, stuck } = gardenMatch(
        course,
        i % 2 ? ['medium', 'medium'] : ['easy', 'medium', 'hard', 'medium'],
        i,
      );
      expect(stuck).toBe(0);
      if (Math.max(...s.scores) === goalOf(courseOf(s))) home++;
    }
    expect(home).toBeGreaterThanOrEqual(7);
  }
});

it('plays better on harder levels in a garden', () => {
  let won = 0;
  for (let i = 0; i < 20; i++) {
    const seat = i % 2;
    const { s } = gardenMatch('full', seat ? ['easy', 'medium'] : ['medium', 'easy'], i);
    if (s.winners.length === 1 && s.winners[0] === seat) won++;
  }
  expect(won).toBeGreaterThan(12);
});

describe('classic lawn', () => {
  const c = COURSES.full;
  const [A] = c.route;
  const lawn = (spots: Point[], more: Partial<State> = {}): State => ({
    ...start('full', spots.length),
    spots,
    ...more,
  });
  const from = (s: State) =>
    play<typeof game>({ ...game, setup: () => s }, { seats: s.spots.length });
  const shot = (x: number, y: number, d: number) => toShot(x, y, c.lawn.powerFor(d) / 1000);
  const AWAY: Point = [800, 520];

  it('scores for a rival knocked through', async () => {
    const m = await from(
      lawn(
        [
          [A.x - 160, A.y],
          [A.x - 60, A.y],
        ],
        { scores: [3, 0] },
      ),
    );
    await m.move(['hit', shot(1, 0, 500)]);
    expect(m.state.scores).toEqual([3, 1]);
  });

  it('knocks the other ball away or rolls both on', async () => {
    const s = lawn(
      [
        [200, 240],
        [240, 240],
      ],
      { beside: 1, used: [1], left: 2, run: 1 },
    );
    const knock = await from(s);
    await knock.move(['hit', { ...shot(1, 0, 400), kind: 'knock' }]);
    expect(dist(knock.state.spots[0]!, [240, 240])).toBeLessThan(50);
    expect(knock.state.spots[1]![0]).toBeGreaterThan(500);
    const roll = await from(s);
    await roll.move(['hit', { ...shot(1, 0, 400), kind: 'roll' }]);
    expect(roll.state.spots[0]![0]).toBeGreaterThan(320);
  });

  it('ends a turn after five shots', async () => {
    const m = await from(lawn([[A.x - 120, A.y], AWAY], { run: LONGEST_RUN - 1 }));
    await m.move(['hit', shot(1, 0, 220)]);
    expect(m.state.scores[0]).toBe(1);
    expect(m.turn).toEqual([1]);
  });

  it('brings balls in from the edge', async () => {
    const m = await from(
      lawn([
        [700, 300],
        [100, 500],
      ]),
    );
    await m.move(['hit', shot(1, 0, 280)]);
    expect(m.state.spots[0]![0]).toBe(W - INSET);
  });

  it('lets the computer run an easy hoop', async () => {
    const m = await from(lawn([[A.x - 100, A.y], AWAY]));
    await m.move((await m.bot(0, 'hard'))!);
    expect(m.state.scores[0]).toBeGreaterThan(0);
  });
});
