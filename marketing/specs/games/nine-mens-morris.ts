import { video } from 'kit';
import { steady, type Step, type Game, tap, press } from './shared/steady';

const OPEN = { w: 500, css: '.z-board{padding-inline:10px!important;gap:16px!important}.z-board > .z-status,.z-board > button{display:none!important}' };

const cell = (i: number) => `[data-cell="${i}"]`;
const left = (s: any, seat: number) => s.board.filter((x: number) => x === seat + 1).length + s.hand[seat];
const G: Game = {
  crop: ['.z-seats', '.z-cells'],
  async mine(c, m, o) {
    const { from, to, take } = m.move[1];
    if (from >= 0) await press(c, cell(from), o.pick ?? 0.35);
    if (take < 0) return tap(c, cell(to), 0.15);
    // Show the finished mill before taking a piece.
    await press(c, cell(to), o.mill ?? 0.7);
    await tap(c, cell(take), 0.15);
  },
  gap: (m) => (m.move[1].take >= 0 ? 0.9 : 0.75),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.move[1].take >= 0 ? 'X' : '.'}`;

export default video({
  hook: "Shakespeare mentioned this game in a play",
  caption: "Boards for Nine Men's Morris are still carved into the cloister seats of English cathedrals.",
  takes: {
    a: play(1, 14, 3, { gap: 0.9, mill: 0.9 }),
    b: play(86, 18, 3, { pick: 0.3, mill: 0.6 }),
    c: play(42, -3, 3, { open: { level: 'medium' }, pick: 0.5, mill: 0.8, tail: 0.7 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Three in a row takes one of theirs' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Slide back and forth to take again' },
    { take: 'c', from: 0.1, to: 'end', cap: 'With three left, fly anywhere to win' },
  ],
  find: {
    swing: (s) => search(s, 150, tag, ([x, y, z]) => {
      const [p, q, r] = [x, y, z].map((m) => m.move[1]);
      return !x.seat && p.from >= 0 && p.take >= 0 && q.take < 0 && r.take >= 0 && p.from === r.to && p.to === r.from ? left(x.before, 1) : 0;
    }, 3),
    fly: (s) => search(s, 60, tag, ([x, , z]) => (z.last && z.after.over === 'two' && left(x.before, 0) === 3 ? Math.abs(z.move[1].from - z.move[1].to) : 0), 3, { level: 'medium' }),
  },
});
