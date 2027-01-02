import { video } from 'kit';
import { steady, type Step, type Game, aim } from './shared/steady';
import { cellOf, WATER, OFF } from 'repo/games/swap-ahead/path';

const OPEN = { w: 460, h: 760, css: '.z-board{padding-inline:10px!important;gap:18px!important}.z-board > .z-status{display:none!important}.z-dice-foot{visibility:hidden}' };

const kind = (m: Step) => { const l = m.after.last; return l.to === OFF ? 'H' : l.to === WATER ? 'W' : l.hit >= 0 ? (l.to > WATER ? 'K' : 'X') : '.'; };
const G: Game = {
  crop: ['.z-seats', '.sa-board', '.z-dice-row'],
  mine: (c, m) => aim(c, `[data-cell="${cellOf(m.move[1])}"]`, 0.3),
  gap: (m) => (kind(m) === 'K' ? 1.6 : kind(m) === '.' ? 1.1 : 1.35),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => (m.seat ? 'b' : 'a') + kind(m);

export default video({
  hook: 'Race home along an ancient Egyptian path',
  caption: 'This race is based on an ancient Egyptian board game. Two of your pieces side by side protect each other.',
  mood: 'ancient',
  takes: {
    a: play(36, 22, 3),
    b: play(72, 27, 3),
    c: play(102, -3, 3, { tail: 0.7 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Swap with a lone rival and go again' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Knock a rival back to the lotus' },
    { take: 'c', from: 0.1, to: 'end', cap: 'First to bring three pieces home wins' },
  ],
  find: {
    chain: (s) => search(s, 60, tag, (w) => (w[0].k >= 6 && /^aX aX a[.H]$/.test(w.map(tag).join(' ')) ? 1 : 0), 3),
    splash: (s) => search(s, 100, tag, (w) => (/^aK aH b\.$/.test(w.map(tag).join(' ')) ? 1 : 0), 3),
    finish: (s) => search(s, 150, tag, (w) => (w[2].last && tag(w[0]) === 'aH' ? 1 + w[2].after.path[20] : 0), 3),
  },
});
