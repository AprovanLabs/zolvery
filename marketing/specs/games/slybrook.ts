import { video } from 'kit';
import { steady, type Step, type Game, aim } from './shared/steady';
import { harvest, netOf } from 'repo/games/slybrook/rules';

const OPEN = { w: 480, h: 900, css: '.z-board.slybrook{padding:10px!important;gap:12px!important}.sb-foot{display:none!important}' };

const target = (m: Step) => {
  const forks = netOf(m.before.valley).forks;
  return `[data-cell="${m.move[0] === 'flip' ? forks.indexOf(m.move[1]) : forks.length + m.move[1]}"]`;
};
const shift = (m: Step, seat: number) => harvest(m.after, seat) - harvest(m.before, seat);
const G: Game = {
  crop: ['.z-seats', '.sb-valley'],
  mine: (c, m, o) => aim(c, target(m), o.aim ?? 0.45),
  gap: (m) => (m.seat ? 1.1 : 1.15),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.move[0][0]}${m.after.last.gain}`;

export default video({
  hook: 'Steer the only river past your fields',
  caption: 'Flip a gate or plant a field each turn, then score a point for every field of yours the river passes.',
  takes: {
    a: play(114, 6, 3),
    b: play(51, 10, 3),
    c: play(37, 14, 2, { aim: 0.7, gap: 1.5, tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Each field on the river scores a point' },
    { take: 'b', from: 0.1, to: 'end', cap: "Flip a gate and leave your rival dry" },
    { take: 'c', from: 0.1, to: 'end', cap: 'Water all four fields on your last turn' },
  ],
  find: {
    swing: (s) => search(s, 100, tag, ([x]) => (!x.seat && x.k >= 6 && x.move[0] === 'flip' ? shift(x, 0) - shift(x, 1) : 0), 1),
    comeback: (s) => search(s, 100, tag, ([x, y]) => (y.last && !x.seat && x.before.scores[0] <= x.before.scores[1] ? x.after.last.gain : 0), 2),
  },
});
