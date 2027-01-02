import { video } from 'kit';
import { steady, type Step, type Game, tap, press } from './shared/steady';

const OPEN = { w: 500, h: 860, css: '.z-board{padding-inline:10px!important;gap:14px!important}.z-bar,.z-controls{display:none!important}' };

const kind = (m: Step) => m.after.news.kind;
const G: Game = {
  crop: ['.z-seats', '.z-cells'],
  async mine(c, m, o) {
    const to = `[data-cell="${m.move[1].at(-1)}"]`;
    await press(c, to, o.look ?? 0.5);
    await tap(c, to, 0.1);
  },
  gap: (m) => 0.6 + 0.25 * m.after.news.prints + (kind(m) === 'move' ? 0.1 : 0.6),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => (m.seat ? 'b' : 'a') + kind(m)[0] + m.after.news.prints;

export default video({
  hook: 'Track a hidden fox by its prints in snow',
  caption: 'Two hidden foxes hunt for five eggs. Snow keeps your footprints, but rock and the stream leave none.',
  takes: {
    a: play(74, 6, 3),
    b: play(155, 9, 2, { look: 0.9, gap: (m) => (m.seat ? 1.4 : 1.8), tail: 0.4 }),
    c: play(28, -2, 2, { look: 0.8, gap: 1.6, tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.3, to: 'end', cap: 'Sneak up to three squares for an egg' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Follow the prints and steal an egg' },
    { take: 'c', from: 0.1, to: 'end', cap: 'One last steal wins the game' },
  ],
  find: {
    track: (s) => search(s, 200, tag, ([x, y]) => (x.seat && kind(x) === 'move' && kind(y) === 'steal' ? x.after.news.prints : 0), 2),
    last: (s) => search(s, 60, tag, ([x, y]) => (y.last && x.seat && kind(y) === 'steal' ? y.move[1].length : 0), 2),
  },
});
