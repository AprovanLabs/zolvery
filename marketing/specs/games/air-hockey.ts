import { video, score, points, type Score } from 'kit';
import { game } from 'repo/games/air-hockey/game';

/** Films up to step `at` of a seeded match, showing `scores` before it. */
const point = (seed: number, at: number, scores: number[], o: Score = {}) =>
  score({ open: { seed, dpr: 2.4 }, at, set: { scores }, lead: 3, ...o });

const view = { from: 0.1, to: 'end' };

export default video({
  hook: 'Slide your mallet and shoot for the goal',
  caption: 'Air hockey for two. The first to seven goals wins.',
  takes: {
    a: point(6, 5869, [1, 1], { clock: 140 }),
    b: point(1, 900, [3, 2], { clock: 100 }),
    c: point(1, 8884, [6, 5], { tail: 1.5 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Swing faster for a harder shot' },
    { take: 'b', ...view, cap: 'Bank the puck off the side rail' },
    { take: 'c', ...view, cap: 'Win a long rally to take the game' },
  ],
  find: {
    goals: (s, count = '6') => points(s, game, +count, ({ seed, at, state, past }) => {
      const last = past[past.length - 1], hit = past[Math.max(0, past.length - 1 - last.age)].puck;
      if (past.some((p) => p.phase !== 'play')) return;
      console.log(seed, at, state.call, state.scores.join('-'), 'rally', last.rally, 'from', Math.round(hit.x), 'speed', Math.round(Math.hypot(hit.vx, hit.vy)));
    }),
  },
});
