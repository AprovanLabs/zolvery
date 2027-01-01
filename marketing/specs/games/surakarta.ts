import { video } from 'kit';
import { steady, type Step, type Game, aim, press } from './shared/steady';
import { trailOf } from 'repo/games/surakarta/board';

const OPEN = { w: 500, css: '.z-board{padding-inline:10px!important;gap:14px!important}.z-board > .z-status{display:none!important}' };

const cell = (i: number) => `[data-cell="${i}"]`;
const loops = (m: Step) => (m.after.last.run ? trailOf(m.after.last.run).filter((x) => x < 0).length : 0);
const G: Game = {
  crop: ['.z-seats', '.sk-board'],
  async mine(c, m, o) {
    await press(c, cell(m.move[1].from), 0.25);
    await aim(c, cell(m.move[1].to), o.aim ?? 0.4);
  },
  gap: (m) => (loops(m) ? 1.1 + 0.2 * loops(m) : 0.7),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${loops(m) || '.'}`;

export default video({
  hook: 'Race around corner loops to capture',
  caption: 'Surakarta is named after a city in Java. A piece has to travel around at least one loop before it can capture.',
  takes: {
    a: play(233, 12, 3),
    b: play(50, 18, 3),
    c: play(142, -3, 3, { tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Follow the line onto an enemy piece' },
    { take: 'b', from: 0.1, to: 'end', cap: 'One capture can take two loops' },
    { take: 'c', from: 0.1, to: 'end', cap: 'The first to capture six wins' },
  ],
  find: {
    loops: (s) => search(s, 100, tag, ([x, y, z]) => (!x.seat && x.k >= 4 && loops(x) && !loops(y) && loops(z) ? loops(x) * 2 + loops(z) + (z.last ? 5 : 0) : 0), 3),
  },
});
