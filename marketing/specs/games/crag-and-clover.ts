import { video } from 'kit';
import { scores } from 'repo/games/crag-and-clover/rules';
import { at, paced, type M } from './shared/paced';
import { aim } from './shared/steady';

const { shot, search } = paced({
  open: { level: 'medium', settings: { land: 'mainland' }, w: 640, h: 640, dpr: 2.2, speed: 'normal', css: '.z-board > .z-status{display:none!important}' },
  crop: ['.z-seats', '.z-cells'], pad: 12, len: 4.6, lead: 0.25, tail: 0.3,
  w: (m) => (m.seat ? 0.8 : 1.4 + 0.3 * m.b.last.took.length),
  act: (c, m) => aim(c, at(m.mv[1]), m.b.last.took.length ? 0.9 : 0.4),
});

const took = (m: M): number[] => m.b.last.took;
const high = (m: M) => m.a.height[m.mv[1]];
const below = (m: M) => took(m).filter((j) => m.a.height[j] < high(m));
const level = (m: M) => took(m).filter((j) => m.a.height[j] === high(m));
const lead = (s: any) => { const [a, b] = scores(s); return a - b; };
const mine = (ms: M[]) => ms.every((m, k) => m.seat === k % 2 && m.b.last.passed < 0);

export default video({
  hook: 'Take the meadows from the high ground',
  caption: 'A quick duel over a new map. Low meadows pay the most, and claiming the land above them takes them from your rival.',
  takes: { a: shot(26, 2, 3), b: shot(26, 14, 3, { w: (m) => (m.k ? 0.8 : 2) }), c: shot(101, -2, 2, { tail: 0.8 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Meadows are worth the most points' },
    { take: 'b', from: 0, to: 'end', cap: 'Higher ground takes the land below' },
    { take: 'c', from: 0, to: 'end', cap: 'One last claim takes the lead' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => mine(ms) && ms[0].i <= 6 && ms.every((m) => !took(m).length) && high(ms[0]) === 0 && high(ms[2]) === 0 && 10 - ms[0].i],
      b: [3, (ms) => mine(ms) && !level(ms[0]).length && below(ms[0]).length >= 2 && below(ms[0]).length * 2 + below(ms[0]).filter((j) => !ms[0].a.height[j]).length + high(ms[0]) - took(ms[1]).length],
      end: [2, (ms) => mine(ms) && took(ms[0]).length && lead(ms[0].a) <= 0 && took(ms[0]).length * 2 - lead(ms[0].a) / 2],
    }, 200),
  },
});
