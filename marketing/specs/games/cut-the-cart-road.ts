import { video } from 'kit';
import { groundOf, income } from 'repo/games/cut-the-cart-road/rules';
import { at, paced, press, type M } from './shared/paced';
import { aim } from './shared/steady';

const { shot, search } = paced({
  open: { level: 'medium', settings: { land: 'mainland' }, w: 640, h: 640, dpr: 2.2, speed: 'normal', css: '.z-board > .z-status{display:none!important}' },
  crop: ['.z-seats', '.z-cells'], pad: 12, len: 4.6, lead: 0.25, tail: 0.3,
  w: (m) => (m.seat ? 0.8 : m.b.last.cut.length ? 2.6 : m.mv[0] === 'ride' ? 1.9 : 1.3),
  async act(c, m) {
    const [kind, to] = m.mv;
    if (kind === 'ride') await press(c, m.a.riders[0], 0.45);
    await aim(c, at(to), m.b.last.cut.length ? 1 : 0.4);
  },
});

const towns = (s: any, seat: number) => income(groundOf(s), s.road, seat);
const town = (m: M) => m.mv[0] === 'build' && m.a.villages.includes(m.mv[1]);
const cut = (m: M) => m.b.last.cut.length;
const lost = (m: M) => towns(m.a, 1 - m.seat) - towns(m.b, 1 - m.seat);
const mine = (ms: M[]) => ms.every((m, k) => m.seat === k % 2 && m.b.last.passed < 0);

export default video({
  hook: 'Send your rider to cut their road',
  caption: 'Build roads to villages that pay every turn, or ride out and cut your rival off from theirs.',
  takes: { a: shot(5, 2, 3), b: shot(126, 18, 3, { len: 5.4 }), c: shot(115, 16, 1, { len: 4, tail: 1 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Villages on your road pay every turn' },
    { take: 'b', from: 0, to: 'end', cap: 'Or send your rider after their road' },
    { take: 'c', from: 0, to: 'end', cap: 'They lose any road cut off from home' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => mine(ms) && ms.every((m) => m.mv[0] === 'build') && town(ms[2]) && 1 + (town(ms[0]) ? 5 : 0) + (town(ms[1]) ? 2 : 0) + towns(ms[2].b, 0) - ms[0].i / 10],
      b: [1, (ms) => mine(ms) && cut(ms[0]) && ms[0].b.last.path.length >= 3 && ms[0].a.road[ms[0].a.riders[0]] === 0 && cut(ms[0]) + 3 * lost(ms[0]) + ms[0].b.last.path.length],
      c: [3, (ms) => mine(ms) && ms[0].mv[0] === 'ride' && !cut(ms[0]) && ms[0].b.last.path.length >= 3 && ms[1].mv[0] === 'build' && cut(ms[2]) >= 2 && cut(ms[2]) + 3 * lost(ms[2]) + ms[0].b.last.path.length],
    }, 200),
  },
});
