import { video, type Cap } from 'kit';
import { paced, pick } from './shared/paced';
import { holders, isLate, steps, tally } from 'repo/games/late-orders/rules';

/** My orders in a window; each closes a round. */
const mine = (ms: any[]) => ms.filter((m) => m.seat === 0);
const o = (m: any) => m.mv[1];
const real = (m: any) => o(m).piece >= 0 && o(m).to !== m.a.at[o(m).piece];
const now = (m: any) => real(m) && !isLate(m.a.at, o(m).piece);
const cl = (m: any) => m.b.frames.at(-1).clashes;
const won = (m: any) => cl(m).some((c: any) => c.won === 0 && c.power[0] >= 2);
const flags = (s: any) => tally(holders(s.flags, s.at));
const walking = (s: any) => s.goal.slice(0, 4).filter((x: number) => x >= 0).length;

const GAME = {
  open: { w: 460, h: 800, css: '.z-bar,.lo-hint,.lo-actions{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  w: (m: any) => (m.seat ? 0.01 : 1),
  act: (c: Cap, m: any) => (real(m) ? pick(c, m.a.at[o(m).piece], o(m).to, 0.45) : undefined),
};
const { shot, search } = paced(GAME as any);

export default video({
  hook: 'Give one secret order and your troops march on',
  caption: 'Give one secret order a round and hold two of the three flags. Woods hide whoever stands in them.',
  takes: { a: shot(103, 4, 6, { len: 5.2 }), b: shot(18, 6, 4), c: shot(3, -4, 4, { tail: 0.6, w: (m) => (m.seat ? 0.01 : m.last ? 0.5 : 1.2) }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Each piece keeps walking to its goal' },
    { take: 'b', from: 0, to: 'end', cap: 'Outnumber a rival to push them home' },
    { take: 'c', from: 0, to: 'end', cap: 'Hold two flags for two rounds to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [6, (ms) => { const r = mine(ms); return ms[0].seat === 1 && r[0].a.round >= 1 && r[0].a.round <= 3 && r.every((m) => now(m) && !cl(m).length && steps(m.a.at[o(m).piece], o(m).to) >= 2) && r.filter((m) => m.a.flags.includes(o(m).to)).length * 3 + walking(r[2].b); }],
      b: [4, (ms) => { const r = mine(ms); return ms[0].seat === 1 && r.every(now) && won(r[1]) && !cl(r[0]).length && cl(r[1]).length === 1 && 1 + cl(r[1])[0].power[0] + (r[1].a.flags.includes(cl(r[1])[0].at) ? 3 : 0); }],
      end: [4, (ms) => { const r = mine(ms); return r[1].b.streak[0] >= 2 && r[0].b.streak[0] === 1 && r.every(now) && 1 + flags(r[1].b)[1] * 2 + (won(r[0]) ? 4 : 0) + (won(r[1]) ? 3 : 0); }],
    }, 150),
  },
});
