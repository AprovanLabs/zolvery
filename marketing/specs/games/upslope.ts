import { video } from 'kit';
import { steady, type Step, type Game, tap } from './shared/steady';

const OPEN = { w: 500, h: 700, dpr: 2.25, css: '.z-board{padding-inline:10px!important}.u-hint{display:none!important}' };

const G: Game = {
  async setup(c) { c.setClip(await c.between('.z-seats', c.loc('.u-climb').last(), 10)); },
  mine: (c, m) => tap(c, `[data-at="${m.move[1]}"] b`, 0.25),
  after: (c, m) => c.cue(gain(m) ? 'place' : 'tok', 0.7),
  gap: (m) => (m.seat ? 0.7 : 0.9),
};
const { play, search } = steady(OPEN, G);
const gain = (m: Step) => m.after.scores[m.seat] - m.before.scores[m.seat];
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.after.taken[m.seat].at(-1)}${gain(m) ? '' : 'x'}`;

export default video({
  hook: 'Score by taking a higher tile each turn',
  caption: 'Two players share twenty tiles in five stacks, and everyone can see what lies underneath.',
  takes: {
    a: play(226, 6, 5),
    b: play(350, 6, 5),
    c: play(196, 16, 4, { gap: (m) => (m.seat ? 0.9 : 1.1), tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Climb from 7 to 9 to 10' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Drop to 1 to start a new climb' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Your last tile wins it from behind' },
  ],
  find: {
    climb: (s) => search(s, 300, tag, (w) => (!w[0].seat && w[0].k >= 4 && gain(w[0]) && gain(w[2]) && gain(w[4]) ? gain(w[0]) + gain(w[2]) + gain(w[4]) : 0), 5),
    comeback: (s) => search(s, 400, tag, ([, , z, e]) => (e.last && z.before.scores[0] <= z.before.scores[1] ? gain(z) : 0), 4),
  },
});
