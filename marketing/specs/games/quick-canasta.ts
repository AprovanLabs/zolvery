import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, press, film, look, span } from './shared/cards';
import * as Q from 'repo/games/quick-canasta/rules';

const card = (x: string) => `.z-hand [data-card="${x}"]`;
const lead = (e: Ev) => e.mv[1][0].cards.find((c: any) => !Q.isWild(c)) ?? e.mv[1][0].cards[0];
const cfg = {
  seeds: 50, crop: ['.z-seats', '.qc-table', '.z-hand'], css: '.z-status,.qc-acts,.z-reference{display:none!important}', extra: 60,
  // One set at a time.
  choose: async (s: any, seat: number, _: number, bot: any) => { const m = await bot(); return !seat && m[0] === 'lay' && m[1].length > 1 && typeof Q.tryLay(s.hands[0], s.melds[0], [m[1][0]]) !== 'string' && Q.allowed(Q.tryLay(s.hands[0], s.melds[0], [m[1][0]]) as any) ? ['lay', [m[1][0]]] : m; },
  act: async (c: Cap, e: Ev) => {
    if (e.mv[0] === 'lay') { await press(c, card(lead(e)), 0.4); for (const w of e.mv[1][0].cards) if (Q.isWild(w) && w !== lead(e)) await press(c, card(w), 0.25); }
    if (e.mv[0] === 'discard') await press(c, card(e.mv[1]), 0.35);
  },
  tap: (e: Ev, c: Cap) => (e.mv[0] === 'draw' ? '.qc-deck' : e.mv[0] === 'take' ? c.loc('.qc-pile .z-card').last() : card(e.mv[0] === 'lay' ? lead(e) : e.mv[1])),
  gap: (e: Ev) => (e.mv[0] === 'take' ? 1 : e.mv[0] === 'lay' ? 0.8 : 0.5),
};
const shot = film(cfg);
const gain = (e: Ev) => Q.points(e.b.melds[0]) - Q.points(e.a.melds[0]);
const one = (e: Ev) => e.mv[0] === 'lay' && e.mv[1].length === 1;

const shots: Record<string, Shot> = {
  // Lay down a set.
  a: { back: 1, n: 3, rate: (e) => { if (e.seat || !one(e) || e.a.hands[0].length > 11 || e.mv[1][0].cards.length < 3 || e.b.melds[0].length === e.a.melds[0].length) return 0; const w = span(e, 3, -1); return w.length && w[0].mv[0] === 'draw' && w[2].mv[0] === 'discard' && !w[2].end ? e.mv[1][0].cards.length + e.a.melds[1].length / 10 : 0; } },
  // Take the whole pile.
  b: { back: 1, lead: 0.6, tail: 0.1, len: 3.3, extra: 40,
    // The rival's discard lands, the match shows for a second, then the pile is taken.
    gap: (e: Ev) => (e.seat ? 1.4 : 1.1),
    rate: (e) => (e.i > 0 && !e.seat && e.mv[0] === 'take' && !e.end && ev(e.r, e.i - 1).mv[0] === 'discard' && e.a.pile.length >= 5 && e.a.pile.length <= 8 && e.a.melds[0].length + e.a.melds[1].length <= 6 ? e.a.pile.length + Math.min(gain(e), 13) / 2 : 0) },
  // Make a canasta and go out.
  c: { back: 2, win: true, tail: 1.6, rate: (e) => { if (!e.end || e.b.out !== 0) return 0; const w = span(e, 3, -2); return w.every((f) => !f.seat && (f.mv[0] !== 'lay' || one(f))) ? 1 + w.reduce((n, f) => n + gain(f), 0) : 0; } },
};

export default video({
  hook: 'Carry off the whole discard pile',
  caption: 'A one-hand canasta for two players. Twos are wild and a set of five is worth 10 extra points.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Lay down sets of matching cards' },
    { take: 'b', cap: 'Match the top card to take the pile' },
    { take: 'c', cap: 'Make a canasta, then go out' },
  ],
  find: { moments: look(cfg, shots) },
});
