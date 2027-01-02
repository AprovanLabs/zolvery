import { describe, expect, it } from 'vitest';
import { defineGame } from '../core';
import { courseSummary, miniCourse } from '../mini/course';
import type { MiniContext } from '../mini/types';
import { chance } from '../runtime/chance';
import { play } from '../test';
import {
  COURSE_BASE,
  COURSE_OUT,
  type CourseRules,
  courseCells,
  courseFacing,
  courseFor,
  courseLap,
  courseLayout,
  courseLinks,
  coursePath,
  courseRing,
  courseSeats,
  raceCourse,
  raceLead,
  turnCourse,
} from './course';
import {
  type CourseRaceRules,
  type CourseState,
  courseArgs,
  courseCount,
  courseCountSetting,
  courseRace,
} from './courserace';

const random = chance('ab'.repeat(32));
const line = (n: number) => Array.from({ length: n }, (_, i) => i);
const course = (rules: Partial<CourseRules> = {}) =>
  raceCourse({ routes: line(10), owners: 2, each: 3, ...rules });
const B = COURSE_BASE;

describe('raceCourse', () => {
  it('brings pieces out of their base', () => {
    expect(course().moves(course().opening(), 0, 3)).toMatchObject([{ piece: 0, to: 2 }]);
    const c = course({ enter: [6] });
    expect(c.moves(c.opening(), 0, 5)).toEqual([]);
    expect(c.moves(c.opening(), 0, 6)).toMatchObject([{ from: B, to: 0 }]);
    expect(c.waiting(c.opening(), 1)).toBe(3);
  });

  it('finishes exactly, freely, or by bouncing', () => {
    const at = [8, B, B, B, B, B];
    expect(course().try(at, 0, 3)).toBeNull();
    expect(course().try(at, 0, 2)?.to).toBe(10);
    expect(course({ finish: 'any' }).try(at, 0, 5)?.to).toBe(10);
    const c = course({ finish: 'bounce' });
    const m = c.try(at, 0, 4)!;
    expect(m.to).toBe(8);
    expect(c.path(m)).toEqual([8, 9, 9, 8]);
  });

  it('captures except on safe squares and in lanes', () => {
    const c = course({ safe: [4], lane: 2 });
    const at = [1, B, B, 3, 4, 8];
    expect(c.after(at, c.try(at, 0, 2)!)[3]).toBe(B);
    expect(c.try(at, 0, 3)?.hit).toEqual([]);
    expect(c.try([6, B, B, 8, B, B], 0, 2)?.hit).toEqual([]);
    expect(c.inLane(0, 8)).toBe(true);
    const out = course({ out: true, capture: 'one' });
    const two = [1, B, B, 3, 3, B];
    expect(out.after(two, out.try(two, 0, 2)!).slice(3)).toEqual([COURSE_OUT, 3, B]);
    expect(out.alive(out.after(two, out.try(two, 0, 2)!), 1)).toBe(2);
  });

  it('stacks pieces', () => {
    const at = [1, 3, B, B, B, B];
    expect(course().try(at, 0, 2)).toBeNull();
    expect(course({ stack: 'share' }).try(at, 0, 2)?.joins).toBe(1);
    expect(course({ stack: 'share', most: 1 }).try(at, 0, 2)).toBeNull();
    const pair = [3, 3, B, 5, 5, 7];
    const c = course({ stack: 'join', capture: 'size' });
    const m = c.moves(pair, 0, 2)[0];
    expect(m).toMatchObject({ size: 2, hit: [3, 4] });
    expect(c.after(pair, m).slice(0, 2)).toEqual([5, 5]);
    expect(c.try([7, 5, 5, 3, B, B], 3, 2)).toBeNull();
  });

  it('blocks the way with stacks', () => {
    const c = course({ stack: 'either', block: 2, breaks: true });
    const at = [1, 1, 10, 3, 3, B];
    expect(c.blocked(at, 3, 0)).toBe(true);
    expect(c.moves(at, 0, 4)).toEqual([]);
    const list = c.moves(at, 0, 2);
    expect(list).toMatchObject([{ size: 2, hit: [3, 4] }]);
    expect(() => c.find(list, 0, 2, false)).toThrow();
    expect(c.find(list, 0, 2, true)).toBe(list[0]);
    expect(c.moves(at, 0, 1).map((m) => m.size)).toEqual([1, 2]);
    expect(course({ stack: 'either', block: 2 }).moves(at, 0, 2)).toEqual([]);
  });

  it('lets teammates share and win together', () => {
    const c = course({ owners: 4, each: 1, teams: 2 });
    expect(c.try([1, B, 3, B], 0, 2)?.hit).toEqual([]);
    expect(c.winner([10, B, 3, B])).toBe(-1);
    expect(c.winner([10, B, 10, B])).toBe(0);
  });

  it('goes round loops and shut gates', () => {
    const c = course({ gate: 6 });
    const at = [5, B, B, B, B, B];
    expect(c.try(at, 0, 2, false, { shut: [true, false] })?.to).toBe(1);
    expect(c.try(at, 0, 2)?.to).toBe(7);
    expect(courseLinks(c)).toContainEqual([5, 0]);
    const l = course({ loop: 4, stride: (n) => n + 1 });
    expect(l.try([9, B, B, B, B, B], 0, 1)?.to).toBe(5);
    expect(l.try(at, 0, 1, false, { may: () => false })).toBeNull();
  });

  it('leaps and sweeps', () => {
    const c = course({
      leap: (_, at) => (at === 2 ? [6] : null),
      sweep: () => [4],
    });
    const m = c.try([0, B, B, 2, 4, 6], 0, 2)!;
    expect(m).toMatchObject({ land: 2, to: 6, hit: [3, 5, 4] });
    expect(c.path(m)).toEqual([0, 1, 2, 6]);
    expect(c.try([0, 6, B, B, B, B], 0, 2)?.to).toBe(2);
  });

  it('measures the risk of capture', () => {
    const c = course();
    const odds = [
      { value: 1, p: 0.5 },
      { value: 2, p: 0.5 },
    ];
    expect(c.threats([3, B, B, 1, B, B], odds)[0]).toBe(0.5);
    expect(c.threats([3, B, B, 1, B, B], odds, undefined, () => true)[0]).toBe(0);
  });
});

describe('course layouts', () => {
  it('builds routes', () => {
    expect(courseRing(3)).toEqual([0, 1, 2, 5, 8, 7, 6, 3]);
    expect(courseRing(3, 3, 0, true).slice(0, 2)).toEqual([0, 3]);
    expect(courseRing(3, 3, 1)).toEqual([4]);
    expect(courseLap([0, 1, 2, 3], 2, 3, [9])).toEqual([2, 3, 0, 9]);
    expect(courseSeats(2)).toEqual([0, 2]);
    expect(courseSeats(3)).toEqual([0, 1, 2]);
    const make = courseFor((n) => ({ n }));
    expect(make(2)).toBe(make(2));
    expect(raceLead([10, 4], 0)).toBe(6);
  });

  it('places and turns cells', () => {
    const c = course({ routes: line(3) });
    const l = courseLayout(
      [
        [0, 1],
        [1, 1],
        [2, 1],
      ],
      {
        bases: [
          [0, 2],
          [0, 0],
        ],
        homes: [
          [3, 1],
          [3, 1],
        ],
        margin: 0.5,
      },
    );
    expect([l.width, l.height, l.at.length]).toEqual([4, 3, 6]);
    expect(l.homes).toEqual([5, 5]);
    const at = [B, 1, 3, B, B, B];
    expect(courseCells(c, l, at)[4]).toEqual([3, 4, 5]);
    expect(coursePath(c, l, c.try(at, 0, 1)!)).toEqual([3, 0]);
    expect(coursePath(c, l, c.try(at, 1, 2)!)).toEqual([1, 2, 5]);
    const t = turnCourse(l, 1);
    expect([t.width, t.height]).toEqual([3, 4]);
    expect(t.place(0, 1)).toEqual(t.at[0]);
    const u = turnCourse(l, courseFacing(l, 5));
    expect(u.at[5][1]).toBeGreaterThan(u.height / 2);
  });
});

const make = (
  more: Partial<CourseRaceRules<CourseState>> = {},
  rules: Partial<CourseRules> = {},
) => {
  const c = course({ stack: 'share', ...rules });
  return courseRace<CourseState>({
    course: () => c,
    roll: (r) => [r.die(3)],
    bot: { odds: [1, 2, 3].map((value) => ({ value, p: 1 / 3 })) },
    ...more,
  });
};

describe('courseRace', () => {
  it('runs a whole game through defineGame', async () => {
    const race = make({ played: (_, m) => m.hit.length > 0 });
    const game = defineGame({
      name: 'Race',
      description: 'A race.',
      seats: 2,
      setup: ({ random }) => race.start(2, {}, random),
      ...race.game,
    });
    const m = await play(game);
    expect(await m.refused(['move', [5, 1, 0]])).toMatch(/can't move/);
    expect(await m.refused(['move', 1 as any])).toMatch(/Pick/);
    await m.autoplay('medium');
    expect(m.result?.winners).toHaveLength(1);
    expect(race.scores(m.state)[m.result!.winners[0]]).toBe(3);
  });

  it('grants extra throws and plays dice singly', () => {
    const race = make({ split: 'sum', roll: () => [1, 2], played: (_, m) => m.hit.length > 0 });
    const s = race.start(2, { at: [0, B, B, 1, B, B] }, random);
    expect(race.counts(s)).toEqual([1, 2, 3]);
    race.play(s, race.course(s).find(race.moves(s), 0, 1), random);
    expect(s.last).toMatchObject({ victim: 1, struck: [1], again: true });
    expect(race.counts(s)).toEqual([2]);
    expect(race.again(s)).toBe(false);
    race.play(s, race.course(s).find(race.moves(s), 0, 2), random);
    expect([s.turn, race.again(s)]).toEqual([0, true]);
    race.play(s, race.course(s).find(race.moves(s), 0, 3), random);
    expect([s.turn, s.at[0]]).toEqual([1, 6]);
  });

  it('settles long games and finds a move at every strength', () => {
    for (const split of [false, true]) {
      const race = make({ split, roll: (r) => [r.die(3), r.die(3)], limit: 12 });
      const s = race.start(2, {}, random);
      for (const strength of ['easy', 'medium', 'hard'] as const)
        while (race.outcome(s) === null && s.plies < 12) {
          race.play(s, race.choose(s, strength, random)!, random);
          if (s.plies % 4 === 0) break;
        }
      expect(race.outcome(s)).not.toBeNull();
      expect(s.dice).toEqual([]);
    }
  });

  it('takes a winning move', () => {
    const race = make();
    const s = race.start(2, { at: [10, 10, 8, 2, B, B] }, random);
    s.at[0] = 1;
    s.dice = [2];
    s.at[3] = 3;
    expect(courseArgs(race.choose(s, 'hard', random)!)).toEqual([0, 2, 0]);
  });

  it('offers a choice of counts', () => {
    expect(courseCountSetting('Pieces', [2, 3], 3)).toMatchObject({ default: '3' });
    expect(courseCountSetting('Pieces', [2, 3], 'Auto')).toMatchObject({ default: 'auto' });
    expect(courseCount('auto', [2, 3], 3)).toBe(3);
    expect(courseCount('2', [2, 3], 3)).toBe(2);
  });

  it('draws mini views and summaries', () => {
    const race = make({ split: true, roll: () => [1, 2] }, { each: 4 });
    const s = race.start(2, { at: [0, 2, 4, 6, 3, B, B, B] }, random);
    const layout = courseLayout(
      line(10).map((i) => [i % 5, Math.floor(i / 5)] as const),
      {
        bases: [
          [0, 2],
          [1, 2],
        ],
        homes: [
          [2, 2],
          [2, 2],
        ],
      },
    );
    const ctx: MiniContext = {
      seats: 2,
      settings: {},
      turn: [0],
      result: null,
      seq: 0,
      me: 0,
      myTurn: true,
      room: 'square',
      watching: false,
      daily: false,
    };
    const n = race.moves(s).length;
    expect(miniCourse(race, s, ctx, { layout }).moves).toHaveLength(n);
    const grouped = miniCourse(race, s, ctx, { layout, buttons: true });
    expect(grouped.moves).toHaveLength(n);
    expect(new Set(grouped.moves.map((m) => ('to' in m ? m.to : ''))).size).toBe(3);
    expect(miniCourse(race, s, { ...ctx, room: 'watch' }, { layout }).parts).toHaveLength(1);
    const sum = courseSummary(race, s, ctx, { layout });
    expect(sum.scores).toEqual([0, 0]);
    expect(sum.board).toMatchObject({ rows: 3, cols: 5 });
  });
});
