import { video } from 'kit';
import { steady, type Step, type Game, tap, press } from './shared/steady';

const OPEN = { w: 580, h: 900, dpr: 2, css: '.z-board{gap:10px!important;padding:10px!important}.z-bar,.mj-hint{display:none!important}' };

const G: Game = {
  async setup(c, o) {
    const b = await c.bounds(['.mj-table', '.z-hand'], 8, 12);
    c.setClip(b);
    // Keep the winning hand in the middle of the same frame.
    if (o.end) await c.frame.addStyleTag({ content: `.z-board:has(.mj-end){min-height:${b.y + b.height}px!important;justify-content:center!important}` });
  },
  async mine(c, m, o) {
    if (m.move[0] === 'discard') {
      const t = c.loc(`.z-hand [data-card="${m.move[1]}"]`);
      await press(c, t, o.hold ?? 0.45);
      await tap(c, t, 0.1);
    } else {
      await c.rec(o.think ?? 0.8);
      await tap(c, '.mj-act button', 0.15);
    }
  },
  gap: (m) => (m.move[0] === 'claim' ? 1 : m.seat ? 0.6 : 0.7),
};
const { play, search } = steady(OPEN, G);
const tag = (m: Step) => `${m.seat}:${m.move[0] === 'claim' ? m.move[1].take : m.move[0]}`;

export default video({
  hook: 'Build four sets and a pair to win',
  caption: 'Four players draw and discard tiles, and you can take a tile someone else just threw away.',
  takes: {
    a: play(68, 8, 5, { gap: (m) => (m.seat ? 0.5 : 0.6) }),
    b: play(41, 17, 3, { lead: 0.4, think: 1.1, gap: (m) => (m.move[0] === 'claim' ? 1.2 : 0.6) }),
    c: play(260, -4, 4, { end: true, hold: 0.5, think: 0.7, gap: (m) => (m.seat ? 0.6 : 0.5), tail: 1.5 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Draw a tile, then throw one away' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Claim a discarded dragon for a set' },
    { take: 'c', from: 0.1, to: 'end', cap: 'The last tile you need wins the hand' },
  ],
  find: {
    claim: (s) => search(s, 80, tag, ([x, y, z]) =>
      x.k > 8 && x.move[0] === 'discard' && !y.seat && y.move[1]?.take === 'three' && y.before.offers.filter((o: any) => o.length).length === 1 && z.move[0] === 'discard' ? 1 : 0, 3),
    win: (s) => search(s, 300, tag, (w) =>
      w[3].last && !w[0].seat && w.slice(0, 3).every((m) => m.move[0] === 'discard') ? w[3].after.won.points : 0, 4),
  },
});
