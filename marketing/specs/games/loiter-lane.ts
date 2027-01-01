import { video } from 'kit';
import { steady, type Game, aim } from './shared/steady';
import { score } from 'repo/games/loiter-lane/rules';

const OPEN = { css: '.z-board{padding-inline:10px!important;gap:16px!important}.ll-hint{display:none!important}' };

const G: Game = {
  crop: ['.z-seats', '.ll-lane'],
  mine: (c, m) => aim(c, `[data-stop="${m.move[1]}"]`, 0.45),
  gap: (m) => (m.seat ? 1 : 1.2),
};
const { play, search } = steady(OPEN, G);

export default video({
  hook: 'Whoever is furthest back moves next',
  caption: 'Stroll down the lane with two walkers, picking up coffee, books, and ice cream along the way.',
  takes: {
    a: play(32, 7, 2, { gap: 1.3, tail: 0.5 }),
    b: play(4, 6, 3),
    c: play(65, -3, 3, { tail: 0.9 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'A short step lets you go again' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Grab the book to finish a set' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Two more coffees win it from behind' },
  ],
  find: {
    // A short step that earns another move.
    again: (s) => search(s, 60, (m) => `${m.seat}:${m.after.last.to - m.after.last.from}`, ([x, y]) =>
      x.k >= 4 && !x.seat && x.after.last.walker === y.after.last.walker && !x.after.last.set ? x.before.worth[x.move[1]] + y.before.worth[y.move[1]] : 0, 2),
    // A win from behind in the last three moves.
    comeback: (s) => search(s, 120, (m) => `${m.seat}${m.after.last.set ? 'S' : '.'}`, ([x, y, z]) =>
      z.last && !x.seat && y.seat && !z.seat && score(x.before, 0) <= score(x.before, 1) ? score(x.before, 1) - score(x.before, 0) + 1 : 0, 3),
  },
});
