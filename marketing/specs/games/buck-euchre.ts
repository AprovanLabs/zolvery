import { video } from 'kit';
import { type Ev, type Shot, film, look } from './shared/cards';
import * as B from 'repo/games/buck-euchre/table';

const cfg = {
  seeds: 30, max: 400,
  crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status{display:none!important}',
  gap: (e: Ev) => (e.b.trick.length ? 0.7 : 1.8),
};
const shot = film(cfg);
/** Scores each finished trick and films it, starting after a rival's lead. */
const trick = (f: (t: any[], w: number, mine: string, e: Ev) => number, keep = 0) => (e: Ev) => {
  if (e.mv[0] !== 'play' || e.b.trick.length || !e.b.lastTrick) return 0;
  const { plays: t, winner: w } = e.b.lastTrick;
  const sc = f(t, w, t.find((p: any) => p.seat === 0)?.card, e);
  const skip = keep ? 0 : t[0].seat ? 1 : 0;
  return sc > 0 ? [sc, e.i - t.length + 1 + skip - keep, t.length - skip + keep] : 0;
};
const val = (c: string) => '23456789TJQKA'.indexOf(c[0]);
const suit = (e: Ev, c: any) => B.RULES[e.a.trump].suit(c);
const early = (e: Ev) => e.a.history.length < 12 && e.a.hand > 1;

const shots: Record<string, Shot> = {
  // Win a trick with the high card of the suit led.
  a: { rate: trick((t, w, m, e) => (early(e) && !w && e.a.bidder && t[0].seat && suit(e, m) === suit(e, t[0].card) && suit(e, m) !== e.a.trump ? 1 + val(m) : 0)) },
  // Trump in to take a trick from the high bidder.
  b: { rate: trick((t, w, m, e) => (early(e) && !w && e.a.bidder && t[0].seat === e.a.bidder && suit(e, t[0].card) !== e.a.trump && suit(e, m) === e.a.trump && e.r.hist.slice(e.i).find((h: any) => h.state.hand > e.a.hand || h.result)?.state.last.change[e.a.bidder] > 0 ? 1 + val(t[0].card) : 0)) },
  // Make the bid and reach zero.
  c: { win: true, seeds: 40, tail: 1.8, len: 5, gap: (e) => (e.b.trick.length ? 0.5 : 0.4),
    rate: trick((t, w, m, e) => (e.end && !w && e.b.last.bidder === 0 && e.b.last.change[0] < 0 && e.b.scores[0] <= 0 ? e.b.last.bid : 0)) },
};

export default video({
  hook: 'Race your score from 10 down to zero',
  caption: 'Everyone plays for themselves in this euchre variant. Make your bid to knock points off your score.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Each trick you win takes off a point' },
    { take: 'b', cap: 'Trump the bidder to spoil their bid' },
    { take: 'c', cap: 'Make your bid and reach zero to win' },
  ],
  find: { moments: look(cfg, shots) },
});
