import { video, score, points, type Score } from 'kit';
import { game } from 'repo/games/basketball/game';

/** Films up to step `at` of a seeded match. */
const point = (seed: number, at: number, o: Score = {}) => score({ open: { seed, dpr: 2.4 }, at, lead: 3, ...o });

// The full court is tall, so show the end Maya attacks.
const view = { from: 0.1, to: 'end', crop: [0, 0, 1, 0.68] as [number, number, number, number] };

export default video({
  hook: 'Move the ball and find an open shot',
  caption: 'Basketball played three on three. Friends can fill all six spots in an online game.',
  takes: {
    a: point(12, 2390, { clock: 140 }),
    b: point(7, 6348, { clock: 95 }),
    c: point(39, 5431, { set: { scores: [19, 17] }, clock: 48, tail: 1.5 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Shots from beyond the arc score 3' },
    { take: 'b', ...view, cap: 'Cross over your defender and dunk' },
    { take: 'c', ...view, cap: 'Finish the game with an alley-oop' },
  ],
  find: {
    baskets: (s, count = '40') => points(s, game, +count, ({ seed, at, state, past }) => {
      const passes = past.filter((p, i) => i && p.ball.flight === 'pass' && past[i - 1].ball.flight !== 'pass').length;
      const cross = past.some((p) => p.call === 'ankles' && p.last === 0);
      const low = Math.round(Math.min(...past.map((p) => p.ball.x)));
      if (state.call === 'oop' || (low > 380 && (cross || (state.call === 'three' && passes)))) console.log(seed, at, state.call, state.scores.join('-'), 'passes', passes, cross ? 'crossover' : '', 'low', low);
    }),
  },
});
