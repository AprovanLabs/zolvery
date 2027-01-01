import { video } from 'kit';
import { type Ev, type Shot, film, look } from './shared/cards';

const cfg = {
  open: { settings: { target: '0' } }, seeds: 40,
  crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status{display:none!important}',
  gap: (e: Ev) => (e.b.trick.length ? 0.7 : 1.8),
};
const shot = film(cfg);
/** Scores each finished trick and films it, starting after a rival's lead. */
const trick = (f: (t: any[], w: number, mine: string, e: Ev) => number, keep = 0) => (e: Ev) => {
  if (e.mv[0] !== 'play' || e.b.trick.length) return 0;
  const { plays: t, winner: w } = e.b.lastTrick;
  const sc = f(t, w, t.find((p: any) => p.seat === 0)?.card, e);
  const skip = keep ? 0 : t[0].seat ? 1 : 0;
  return sc > 0 ? [sc, e.i - t.length + 1 + skip - keep, t.length - skip + keep] : 0;
};
const val = (c: string) => '23456789TJQKA'.indexOf(c[0]);
const mid = (e: Ev) => e.a.history.length >= 8 && e.a.history.length < 40 && e.a.bids[0] > 0 && e.a.bids[2] > 0;
const of = (t: any[], s: number) => t.find((p) => p.seat === s).card;

const shots: Record<string, Shot> = {
  // Out of the suit led, trump a high card with a spade.
  a: { rate: trick((t, w, m, e) => (mid(e) && !w && t[0].seat && t[0].card[1] !== 'S' && m[1] === 'S' && t.filter((p) => p.card[1] === 'S').length === 1 ? 1 + Math.max(...t.filter((p) => p.card[1] === t[0].card[1]).map((p) => val(p.card))) : 0)) },
  // Throw a low card under the partner's winning one.
  b: { rate: trick((t, w, m, e) => (mid(e) && w === 2 && t[0].seat && m[1] === t[0].card[1] && of(t, 2)[1] === m[1] && val(m) < 6 && e.a.hands[0].length > 5 ? 1 + val(of(t, 2)) - val(m) : 0)) },
  // Win the last trick and make the bid.
  c: { win: true, tail: 1.8, len: 5, gap: (e) => (e.b.trick.length ? 0.5 : 1.6), rate: trick((t, w, m, e) => {
    const k = e.b.scored?.sides;
    return e.end && !w && k[0].took >= k[0].bid && k[0].bid >= 6 && !e.a.bids.includes(0) ? k[0].total - k[1].total / 2 + 50 : 0;
  }) },
};

export default video({
  hook: 'Team up with your partner to take tricks',
  caption: 'Bid how many tricks you and your partner will take, then use your spades to get there.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Can\'t follow suit? Trump with a spade' },
    { take: 'b', cap: 'Let your partner win this one' },
    { take: 'c', cap: 'Make your bid for 10 points a trick' },
  ],
  find: { moments: look(cfg, shots) },
});
