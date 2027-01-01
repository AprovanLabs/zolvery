import { video } from 'kit';
import { steady, type Step, type Game, tap, press } from './shared/steady';
import { KING, targets, isCorner } from 'repo/games/viking-chess/tafl';

const OPEN = { w: 520, settings: { side: 'defend' }, css: '.z-board{padding-inline:10px!important}.z-board > .z-status{display:none!important}' };

const cell = (i: number) => `[data-cell="${i}"]`;
const G: Game = {
  crop: ['.z-seats', '.v-board'],
  async mine(c, m, o) {
    await press(c, cell(m.move[1].from), o.pick ?? 0.4);
    await tap(c, cell(m.move[1].to), 0.15);
  },
  gap: (m) => (m.after.last.taken.length ? 1.1 : 0.8),
};
const { play, search } = steady(OPEN, G);
const took = (m: Step) => m.after.last.taken.length;
const tag = (m: Step) => (m.seat ? 'b' : 'a') + ('x'.repeat(took(m)) || '.');

export default video({
  hook: 'This is the board game Vikings played',
  caption: 'Hnefatafl was played across the Viking world. The original rules were lost, so these are a modern reconstruction.',
  takes: {
    a: play(33, 9, 3),
    b: play(42, 19, 3),
    c: play(60, -3, 3, { pick: 0.5, gap: 1, tail: 0.8 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Trap a piece between two of yours', cam: [{ at: 0.2, z: 1.45, x: 0.47, y: 0.72, over: 0.7 }] },
    { take: 'b', from: 0.1, to: 'end', cap: 'One move can capture two pieces', cam: [{ at: 0, z: 1.45, x: 0.7, y: 0.66, over: 0 }, { at: 'm1+0.4', z: 1.45, x: 0.7, y: 0.5 }] },
    { take: 'c', from: 0.1, to: 'end', cap: 'Get your king to a corner to win' },
  ],
  find: {
    double: (s) => search(s, 60, tag, ([x]) => (!x.seat && took(x) > 1 ? took(x) : 0), 3),
    escape: (s) => search(s, 60, tag, ([x, , z]) => (z.last && z.after.over.ending === 'escaped' ? 1 + targets(x.after.cells, x.after.cells.indexOf(KING)).filter(isCorner).length : 0), 3),
  },
});
