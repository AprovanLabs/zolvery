import { video } from 'kit';
import { steady, type Step, type Game, aim } from './shared/steady';

const OPEN = { w: 480, h: 860, css: '.z-board{padding-inline:10px!important;gap:14px!important}.z-board > .z-status{display:none!important}.z-dice-foot{visibility:hidden}' };

const G: Game = {
  crop: ['.z-seats', '.yn-board', '.z-dice-row'],
  mine: (c, m) => aim(c, `[data-cell="${m.move[1] || 31}"]`, 0.3),
  gap: (m) => (m.after.last.taken ? 1.5 : m.seat ? 1.1 : 1.3),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => { const l = m.after.last; return (m.seat ? 'b' : 'a') + (l.taken ? 'X' + l.taken : l.to === 30 ? 'H' + l.moved : '.'); };

export default video({
  hook: "Korea's Lunar New Year race game",
  caption: 'Families in Korea play Yut Nori over the Lunar New Year, throwing four wooden sticks to move their pieces.',
  takes: {
    a: play(185, 20, 3),
    b: play(10, 18, 3),
    c: play(46, -3, 3, { tail: 0.7 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Stop on a corner to take the shortcut' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Send their whole stack back to start' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Stack your three and bring them home' },
  ],
  find: {
    stack: (s) => search(s, 100, tag, ([x]) => (!x.seat && x.k >= 6 ? x.after.last.taken : 0), 3),
    finish: (s) => search(s, 100, tag, ([x, , z]) => (z.last && !x.seat ? z.after.last.moved : 0), 3),
  },
});
