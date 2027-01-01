import { video } from 'kit';
import { steady, type Step, type Game, press } from './shared/steady';

const OPEN = { w: 370, h: 700, dpr: 2.8, css: '.z-board{padding-inline:10px!important}.pp-rivals,.z-board > .z-status{display:none!important}' };

const G: Game = {
  crop: ['.z-seats', '.pp-play'],
  async mine(c, m, o) {
    const { from, shape, col } = m.move[1];
    await press(c, `[data-grab="${from * 3 + shape}"]`, 0.35);
    const p = await c.mid(`[data-col="${col}"] [data-place="${col * 4 + Math.min(3, m.before.racks[0][col].length)}"]`);
    await c.page.mouse.move(p.x, p.y);
    await c.settle();
    c.tap(p.x, p.y);
    await c.rec(o.aim ?? 0.5);
    await c.page.mouse.move(1, 1);
    await c.settle();
  },
  gap: (m) => (m.after.last.rows.length ? 1.7 : m.seat ? 0.7 : 0.8),
};
const { play, search } = steady(OPEN, G);
const gain = (m: Step) => m.after.scores[m.seat] - m.before.scores[m.seat];
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${gain(m)}`;

export default video({
  hook: 'Drop pebbles into your rack to fill rows',
  caption: 'Take every pebble of one shape from a bowl. The rest spill into a shared pile that anyone can take from.',
  takes: {
    a: play(27, 6, 3),
    b: play(166, 6, 3),
    c: play(60, 22, 2, { aim: 0.7, gap: (m) => (m.seat ? 1.2 : 1.8), tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'A row of one shape scores six' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Clear three rows with a single drop' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Come from behind on your last turn' },
  ],
  find: {
    combo: (s) => search(s, 200, tag, ([x, y, z]) => (!x.seat && x.k >= 4 && !gain(x) && !gain(y) && z.after.last.rows.length >= 2 ? gain(z) : 0), 3),
    comeback: (s) => search(s, 100, tag, ([x, y]) => (y.last && !x.seat && x.before.scores[0] < x.before.scores[1] ? gain(x) : 0), 2),
  },
});
