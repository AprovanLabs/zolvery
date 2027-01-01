import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, press, film, look, span } from './shared/cards';

const card = (x: string) => `.z-hand [data-card="${x}"]`;
const cfg = {
  open: { settings: { target: '0' } }, seeds: 100, crop: ['.z-bar', '.r-table', '.z-hand'], css: '.z-status,.r-sort,.r-acts{display:none!important}', extra: 90,
  choose: async (s: any, seat: number, _: number, bot: any) => { const m = await bot(); return !seat && m[0] === 'lay' ? ['lay', [m[1][0]]] : m; },
  act: async (c: Cap, e: Ev) => {
    if (e.mv[0] === 'take') await press(c, c.loc('.r-discards .z-card').nth(e.mv[1]), 0.7);
    if (e.mv[0] === 'lay') for (const x of e.mv[1][0].cards) await press(c, card(x), 0.25);
  },
  tap: (e: Ev, c: Cap) => (e.mv[0] === 'draw' ? '.r-piles .z-pile' : e.mv[0] === 'take' ? c.loc('.r-discards .z-card').nth(e.mv[1]) : e.mv[0] === 'lay' ? (e.mv[1][0].onto >= 0 ? c.loc('.r-melds .z-cardgroup').nth(e.mv[1][0].onto) : card(e.mv[1][0].cards[0])) : card(e.mv[1])),
  gap: (e: Ev) => (e.mv[0] === 'take' || e.mv[0] === 'lay' ? 0.9 : 0.5),
};
const shot = film(cfg);
const gain = (e: Ev) => e.b.laid[0] - e.a.laid[0];
const lay = (e: Ev) => (!e.seat && e.mv[0] === 'lay' ? e.mv[1][0] : null);
const tidy = (e: Ev) => e.a.hands[0].length <= 11 && e.a.hands[0].length >= 7 && e.a.melds.length <= 6;

const shots: Record<string, Shot> = {
  // Lay down a meld.
  a: { back: 1, n: 3, rate: (e) => { const l = lay(e), w = span(e, 3, -1); return l && l.onto < 0 && tidy(e) && e.a.melds.length >= 1 && w.length && w[0].mv[0] === 'draw' && w[2].mv[0] === 'discard' && !w[2].end ? gain(e) : 0; } },
  // Dig deep into the discards.
  b: { n: 2, seeds: 50, rate: (e) => { const n = e.a.pile.length - e.mv[1]; return !e.seat && e.mv[0] === 'take' && n >= 4 && e.a.pile.length <= 10 && e.b.hands[0].length <= 13 && lay(ev(e.r, e.i + 1)) && !ev(e.r, e.i + 1).end ? n * 10 + gain(e) : 0; } },
  // Go out.
  c: { back: 2, win: true, tail: 1, extra: 10, crop: ['.z-seats', '.r-table', '.z-hand'], rate: (e) => { if (!e.end || e.b.scored.out !== 0) return 0; const w = span(e, 3, -2); return w.every((f) => !f.seat) && w[0].a.melds.length <= 6 && w.some((f) => lay(f)?.onto === -1) ? 1 + w.reduce((n, f) => n + gain(f), 0) : 0; } },
};

export default video({
  hook: 'Dig through the discards for your meld',
  caption: 'Add cards to any meld on the table and score them yourself. Play with 2 to 4 people.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Lay down sets and runs for points' },
    { take: 'b', cap: 'Take a discard and every card above it' },
    { take: 'c', cap: 'Cards left in hand count against you' },
  ],
  find: { moments: look(cfg, shots) },
});
