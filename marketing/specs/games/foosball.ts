import { video, score, points, type Score } from 'kit';
import { game } from 'repo/games/foosball/game';

/** Films up to step `at` of a seeded match, showing `scores` before it. */
const point = (seed: number, at: number, scores: number[], o: Score = {}) =>
  score({ open: { seed, dpr: 2.4 }, at, set: { scores }, lead: 3, ...o });

const view = { from: 0.1, to: 'end', crop: [0, 0, 1, 0.72] as [number, number, number, number] };

export default video({
  hook: 'Slide your rods to meet the ball',
  caption: 'Foosball for two. Hold the ball too long and your player shoots on their own.',
  takes: {
    a: point(4, 439, [1, 0]),
    b: point(3, 3008, [2, 1], { clock: 75 }),
    c: point(4, 1457, [4, 3], { clock: 40, tail: 1.5 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Pass up the table to your forwards' },
    { take: 'b', ...view, cap: 'Angle your shot past the goalkeeper' },
    { take: 'c', ...view, cap: 'Win with a one-touch shot off the pass' },
  ],
  find: {
    goals: (s, count = '6') => points(s, game, +count, ({ seed, at, state, past }) => {
      if (past.some((p) => p.phase !== 'play' || p.ball.x < 380)) return;
      const path: string[] = [];
      for (const { ball: b } of past) {
        const k = b.has >= 0 ? 'rod' + Math.floor(b.has / 8) : b.flight || '-';
        if (path[path.length - 1] !== k) path.push(k);
      }
      console.log(seed, at, state.call, state.scores.join('-'), path.join(' '), 'bend', Math.round(past[past.length - 1].ball.vy));
    }),
  },
});
