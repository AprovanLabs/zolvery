import { video, type Cap } from 'kit';
import { paced } from './shared/paced';

const grew = (m: any) => m.b.last.flights.length;
const lead = (s: any) => s.scores[0] - s.scores[1];

const GAME = {
  // Keeps the meadow in place when the gusts go away at the end.
  open: { w: 460, h: 760, css: '.gg-hint,.gg-next{display:none!important}.gg-wind[data-over]{display:flex!important;visibility:hidden}' },
  crop: ['.z-seats', '.gg-meadow', '.gg-wind'],
  w: (m: any) => (m.seat ? 0.9 : 1.4),
  async act(c: Cap, m: any) {
    const p = await c.mid(c.loc('.gg-offer > .z-tile').nth(m.mv[1]));
    await c.page.mouse.move(p.x - 3, p.y); await c.page.mouse.move(p.x, p.y); await c.settle();
    await c.rec(0.45);
    c.tap(p.x, p.y);
    await c.page.mouse.move(1, 1);
  },
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Blow seeds downwind to grow a bigger grove',
  caption: 'Seven gusts each. Every tree you own sends out a seed, and rocks stop them short.',
  takes: { a: shot(108, 4, 3), b: shot(117, 8, 3), c: shot(286, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Pick which way the wind blows' },
    { take: 'b', from: 0, to: 'end', cap: 'Every tree sends a seed downwind' },
    { take: 'c', from: 0, to: 'end', cap: 'Have the most trees after seven gusts' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ms[0].i >= 2 && ms[0].i <= 5 && ms[0].seat === 0 && ms.every((m) => grew(m) >= 2) && ms.reduce((n, m) => n + grew(m), 0)],
      b: [3, (ms) => ms[0].i >= 6 && ms[0].i <= 9 && ms[0].seat === 0 && grew(ms[0]) * 2 + grew(ms[2])],
      end: [3, (ms) => ms[1].seat === 0 && grew(ms[1]) * 2 + grew(ms[2]) + (lead(ms[1].a) <= 0 ? 10 : 0) - Math.max(0, lead(ms[2].b) - 5)],
    }, 300),
  },
});
