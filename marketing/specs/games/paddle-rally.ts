import { video, score, points, type Score } from 'kit';
import { game } from 'repo/games/paddle-rally/game';

/** Films up to step `at` of a seeded match, showing `scores` before it. The game is silent, so hits and points get sounds. */
const point = (seed: number, at: number, scores: number[], o: Score = {}) =>
  score({ open: { seed, dpr: 2.4, level: 'medium' }, at, set: { scores }, lead: 3, ...o, sounds: true });

const view = { from: 0.1, to: 'end' };

export default video({
  hook: 'Two paddles and one speeding ball',
  caption: 'A quick duel for two players. After each point, the ball serves toward whoever missed it.',
  takes: {
    a: point(3, 5110, [1, 1], { lead: 4.5, tail: 1 }),
    b: point(12, 1805, [3, 3], { lead: 5.5, tail: 1 }),
    c: point(6, 6123, [6, 5], { lead: 4.5, tail: 1.3 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Hit with the edge to angle the ball' },
    { take: 'b', ...view, cap: 'The ball speeds up with every hit' },
    { take: 'c', ...view, cap: 'First to seven points wins' },
  ],
  find: {
    points: (s, count = '12') => points(s, game, +count, ({ seed, at, state, past }) => {
      const last = past[past.length - 1];
      if (past.some((p) => p.wait > 0)) return;
      console.log(seed, at, state.scores.join('-'), 'hits', last.hits, 'speed', Math.round(last.speed), 'angle', Math.round(last.ball.vy));
    }, { level: 'medium' }),
  },
});
