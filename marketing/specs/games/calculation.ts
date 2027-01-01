import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, carry, film, look, win } from './shared/cards';
import * as K from 'repo/games/calculation/rules';

const rk = (c: string) => 'A23456789TJQK'.indexOf(c[0]) + 1;
/** Deals the same cards in an order a careful player can finish. */
function order(s: any, seed: number) {
  let x = seed * 7919 + 13;
  const rnd = (n: number) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
  const deck = [s.card, ...s.stock], at = [1, 1, 1, 1], out: string[] = [];
  while (deck.length) {
    const f = rnd(4), ahead = rnd(3) ? 0 : 1 + rnd(2);
    const want = K.SEQUENCES[f][Math.min(12, at[f] + ahead)];
    let i = deck.findIndex((c) => rk(c) === want);
    if (i < 0) i = rnd(deck.length);
    const c = deck.splice(i, 1)[0];
    out.push(c);
    const g = [0, 1, 2, 3].find((g) => K.SEQUENCES[g][at[g]] === rk(c));
    if (g !== undefined) at[g]++;
  }
  return { card: out[0], stock: out.slice(1) };
}
const pile = (c: Cap, p: number) => (p < 4 ? c.loc('.k-home').nth(p) : p === 8 ? c.loc('.k-turned') : c.loc('.k-waste .z-pile').nth(p - 4));
const cfg = {
  open: { auto: false }, seeds: 30, crop: ['.k-table'], gap: 0.6,
  choose: (s: any) => { const m = K.suggest(K.see(s), 2); return m ? ['play', m] : ['finish']; },
  tap: (e: Ev, c: Cap) => (e.mv[1].from === 8 ? pile(c, e.mv[1].to).locator('.z-card').last() : pile(c, e.mv[1].from).locator('.z-card').last()),
};
const shot = film(cfg);
const patch = order;
const up = (e: Ev) => e.mv[1]?.to < 4, saved = (e: Ev) => e.mv[1]?.from < 8;

const shots: Record<string, Shot> = {
  // Count by twos: 4, 6, 8.
  a: { patch, n: 4, gap: 0.45, act: (c: Cap, e: Ev, k: number) => (e.mv[1].from === 8 ? carry(c, pile(c, 8).locator('.z-card'), pile(c, e.mv[1].to).locator('.z-card').last(), e, k, 0.5, K.built) : false),
    rate: (e) => { const w = win(e, 4); const twos = w.filter((f) => f.mv[1]?.to === 1).length; return w.length === 4 && e.mv[1]?.to === 1 && e.a.homes[1].length === 1 && twos >= 3 ? twos + w.filter(up).length / 10 : 0; } },
  // Unload a pile saved for later.
  b: { patch, n: 6, gap: 0.55, rate: (e) => { const w = win(e, 6); return w.length === 6 && K.built(e.a) < 44 && up(e) && !saved(e) && w.slice(1).every(saved) ? 1 + w.filter((f) => f.mv[1].from === w[1].mv[1].from).length : 0; } },
  // End every pile on a king.
  c: { patch, back: 5, win: true, gap: 0.45, tail: 1.2, rate: (e) => (e.end && K.built(e.b) === 52 ? 1 + win(ev(e.r, e.i - 5), 6).filter((f) => f.b.homes[f.mv[1].to]?.length === 13).length : 0) },
};

export default video({
  hook: 'Four piles that each count differently',
  caption: 'A solitaire where one pile goes 2, 4, 6 and another goes 3, 6, 9. Suits are ignored.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'This pile counts by twos' },
    { take: 'b', cap: 'Save cards below for later' },
    { take: 'c', cap: 'Finish every pile on a king' },
  ],
  find: { moments: look(cfg, shots) },
});
