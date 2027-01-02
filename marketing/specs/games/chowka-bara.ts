import { video } from 'kit';
import { race, LAYOUT, OUTER, HOME } from 'repo/games/chowka-bara/race';
import { tell, racing, stories, last, ours, steer } from './shared/jan1-board';
import type { M } from './shared/paced';

// The first seat circles outside for a while, then captures and heads inside.
const choose = steer(race, (s, m) => {
  if (s.shut[0]) return s.plies < 24 ? (m.hit.length ? 0 : m.to + (m.from ? 2 : 0)) : m.hit.length * 10;
  if (s.last?.seat === 0 && m.from < OUTER && m.to >= OUTER) return 20 + m.to;
  return 0;
});
const { match, shot } = racing(race, LAYOUT, { open: { count: 3 }, choose });
const enters = (m: M) => last(m).from < OUTER && last(m).to >= OUTER;
const home = (m: M) => last(m).to === HOME;
const tag = (m: M) => `${last(m).by}:${last(m).from}>${last(m).to}${last(m).hit.length ? 'X' + last(m).hit.length : ''}${m.b.opened ? 'O' : ''}${m.b.passed.length ? 'p' : ''}`;
const spread = (m: M) => new Set(m.a.at.map((a: number, i: number) => (a > 0 && a < HOME ? `${Math.floor(i / m.a.pieces)}:${a}` : '')).filter(Boolean)).size;
const clean = (ms: M[]) => ms.every((m) => !m.b.passed.length && !(m.seat && last(m).hit.length));

export default video({
  hook: 'You must catch a rival to reach the center',
  caption: 'In this traditional race game from South India, two to four players throw cowrie shells and circle the board.',
  takes: { a: shot(631, 15, 3, { len: 5 }), b: shot(631, 28, 2, { len: 4.6 }), c: shot(631, -2, 2, { len: 5, tail: 1.3 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Four open shells earn another throw' },
    { take: 'b', from: 0, to: 'end', cap: 'Your first capture opens the inner ring' },
    { take: 'c', from: 0, to: 'end', cap: 'Get all three pieces into the center' },
  ],
  find: {
    log: (s, seed) => tell(match, s, +seed, tag),
    story: (s, n = '700') => stories(match, s, +n, tag, [
      [[2, 3], (ms) => {
        const [x, y, z] = ms;
        if (x.seat || x.i < 8 || !x.a.shut[0] || last(x).by < 4 || last(x).hit.length || !clean(ms) || y.seat || last(y).hit.length) return 0;
        if (z && (!z.seat || last(y).by >= 4)) return 0;
        if (!z && last(y).by >= 4) return 0;
        return spread(x) + (last(x).by === 4 ? 5 : 0) + (last(y).from === last(x).to ? 2 : 0) + (z ? 2 : 0) + (last(x).from > 0 ? 1 : 0);
      }],
      [[2, 3], (ms) => {
        if (!ours(ms) || !ms[0].b.opened || !clean(ms)) return 0;
        const e = ms.slice(1).find(enters);
        if (!e) return 0;
        return spread(ms[0]) + Math.min(4, last(ms[0]).by) + (ms.length === 2 ? 4 : 0) + 2 * last(ms[0]).hit.length + (last(e).to - OUTER) + (ms[1] === e ? 2 : 0) + ms[0].a.at[last(ms[0]).hit[0]] * 0.3;
      }],
      [[2, 3], (ms) => {
        if (ms[0].seat || ms.some((m) => m.seat && last(m).hit.length) || !home(ms.at(-1)!)) return 0;
        const h = ms.filter((m) => !m.seat && home(m)).length;
        return h * 6 + (ours(ms) ? 2 : 0) + (ms.some((m) => last(m).hit.length) ? 2 : 0) + last(ms.at(-1)!).by * 0.5;
      }],
    ]),
  },
});
