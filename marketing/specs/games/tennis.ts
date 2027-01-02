import { video, score, points, type Score } from 'kit';
import { game } from 'repo/games/tennis/game';

const scored = (now: any) => now.phase === 'pause';
/** Films up to step `at` of a seeded match. The game is silent, so hits and points get sounds. */
const point = (seed: number, at: number, o: Score = {}) => score({ open: { seed, dpr: 2.4 }, at, tail: 1.1, scored, sounds: true, ...o });

const view = { from: 0.1, to: 'end' };

export default video({
  hook: 'Angle the ball away from your opponent',
  caption: 'Singles tennis for two. You swing automatically, and where you meet the ball decides where it goes.',
  takes: {
    a: point(6, 1620, { lead: 3.1 }),
    b: point(5, 1482, { lead: 3.2 }),
    c: point(8, 6389, { lead: 3.2, tail: 1.5 }),
  },
  parts: [
    { take: 'a', ...view, cap: 'Serve, then finish on your next shot' },
    { take: 'b', ...view, cap: 'Step inside the baseline to hit hard' },
    { take: 'c', ...view, cap: 'End a long rally to win the match' },
  ],
  find: {
    // Points Maya wins outright.
    winners(s, count = '8') {
      return points(s, game, +count, ({ seed, at, state: t, past }) => {
        if (t.last !== 0 || t.by !== 0 || !t.good) return;
        const hit = past.findLastIndex((p, i) => (past[i + 1] ?? t).hits > p.hits);
        console.log(seed, at, t.call, t.games.join('-'), 'hits', t.hits, 'hard', t.hard, 'across', hit < 0 ? '?' : Math.round(t.spot[1] - past[hit].ball.y));
      }, { scored: (now, was) => was.phase === 'rally' && scored(now) });
    },
  },
});
