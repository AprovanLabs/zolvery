import { video } from 'kit';
import { steady, type Step, type Game, tap } from './shared/steady';

const OPEN = { w: 460, h: 900, css: '.z-board{gap:12px!important;padding-inline:10px!important}.n-hint{display:none!important}' };

const G: Game = {
  crop: ['.z-seats', '.n-sea'],
  async setup(c, o) {
    if (!o.end) return;
    // The finished game swaps in two small boards. Keep the big one, so the last ship sinks where it was hit.
    await c.ev(() => {
      const R = (window as any).cap.rules, call = R.call.bind(R);
      R.call = async (op: string, a: any) => {
        const r = await call(op, a);
        if (op !== 'move' || !r.ok || !r.match.result) return r;
        return { ...r, match: { ...r.match, result: null, turn: [1], state: { ...r.match.state, winner: null, turn: 1 } } };
      };
    });
  },
  mine: (c, m) => tap(c, `.n-sea [data-cell="${m.move[1]}"]`, 0.2),
  after(c, m) {
    const { hit, sank } = m.after.last;
    if (m.seat) return;
    if (sank !== null) { c.cue('crash', 0.9); c.cue(m.last ? 'win' : 'knockHeavy', 0.8, 0, 0.2); }
    else c.cue(hit ? 'hit' : 'splash', 0.8);
  },
  gap: (m) => (m.seat ? 0.2 : m.after.last.sank !== null ? 1.3 : 1),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.after.last.sank !== null ? 'S' + m.after.last.sank : m.after.last.hit ? 'H' : '.'}`;
const run = (w: Step[]) => !w[0].seat && w[0].after.last.hit && w[2].after.last.hit && w[0].after.last.sank === null && w[2].after.last.sank === null;

export default video({
  hook: 'Find and sink five hidden ships',
  caption: 'Hide your own fleet, then take turns firing into enemy waters one square at a time.',
  takes: {
    a: play(33, 24, 5),
    b: play(23, 42, 5),
    c: play(136, -5, 5, { end: true, tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'After a hit, fire right beside it' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Three hits sink their submarine' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Sink the last ship to win' },
  ],
  find: {
    sink: (s) => search(s, 60, tag, (w) => (w[0].k > 20 && run(w) && w[4].after.last.sank !== null ? (w[4].last ? 2 : 1) : 0), 5),
  },
});
