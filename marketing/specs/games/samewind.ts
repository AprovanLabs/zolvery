import { video } from 'kit';
import { steady, type Step, type Game, aim } from './shared/steady';

const OPEN = { w: 500, css: '.z-board{padding-inline:10px!important;gap:16px!important}.w-hint{display:none!important}' };

const G: Game = {
  crop: ['.z-seats', '.z-cells'],
  mine: (c, m, o) => aim(c, `[data-cell="${m.move[1]}"]`, o.aim ?? 0.6),
  gap: 1.05,
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.after.last.caught.join('/')}`;
const len = (m: Step, seat: number) => m.after.last.paths[seat].length - 1;

export default video({
  hook: 'One wind carries both boats the same way',
  caption: 'Each boat catches every fish it sails over, no matter who chose the move. You get six moves each.',
  takes: {
    a: play(268, 4, 3),
    b: play(525, 6, 3),
    c: play(115, 10, 2, { aim: 0.8, gap: 1.4, tail: 0.5 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Sail over fish to score points' },
    { take: 'b', from: 0.1, to: 'end', cap: "Stop your rival's boat against a rock" },
    { take: 'c', from: 0.1, to: 'end', cap: 'One last catch takes the lead' },
  ],
  find: {
    rock: (s) => search(s, 300, tag, ([x, , z]) => {
      const p = x.after.last.paths[1], d = p[1] - p[0], next = p.at(-1) + d;
      const rock = x.before.sea[next] === -1 && (Math.abs(d) === 6 || Math.floor(next / 6) === Math.floor(p.at(-1) / 6));
      return !x.seat && x.k >= 2 && x.k < 8 && rock && len(x, 1) < len(x, 0) && !x.after.last.caught[1] ? x.after.last.caught[0] + z.after.last.caught[0] : 0;
    }, 3),
    comeback: (s) => search(s, 100, tag, ([x, y]) => (y.last && !x.seat && x.before.scores[0] <= x.before.scores[1] ? x.after.last.caught[0] : 0), 2),
  },
});
