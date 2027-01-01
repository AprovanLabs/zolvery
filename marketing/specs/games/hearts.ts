import { video } from 'kit';
import { type Ev, type Shot, film, look } from './shared/cards';
import * as H from 'repo/games/hearts/rules';

const cfg = {
  open: { settings: { length: 'single' } }, seeds: 30,
  crop: ['.z-seats', '.z-table', '.z-hand'], css: '.h-hint,.h-summary .z-button{display:none!important}',
  gap: (e: Ev) => (e.b.trick.length ? 0.7 : 1.8),
};
const shot = film(cfg);

/** Scores each finished trick: (plays, winner, my card, e). */
const trick = (f: (t: any[], w: number, mine: string, e: Ev) => number) => (e: Ev) => {
  if (e.mv[0] !== 'play' || e.b.trick.length) return 0;
  const t = e.b.done.at(-1);
  const sc = f(t, H.winnerOf(t), t.find((p: any) => p.seat === 0).card, e);
  const skip = t[0].seat ? 1 : 0;
  return sc > 0 ? [sc, e.i - 3 + skip, 4 - skip] : 0;
};
const mid = (e: Ev) => e.a.done.length >= 2 && e.a.done.length <= 8;
const val = (c: string) => '23456789TJQKA'.indexOf(c[0]);

const shots: Record<string, Shot> = {
  // Slip under a higher card and leave the hearts to someone else.
  a: { rate: trick((t, w, m, e) => (mid(e) && w && m[1] === t[0].card[1] && H.pointsIn(t) >= 2 && t[0].card[1] !== 'H' && !t.some((p) => p.card === 'QS') && val(t.find((p) => p.seat === w).card) > val(m) ? H.pointsIn(t) + (t[0].seat ? 3 : 1) : 0)) },
  // Out of the suit led, drop the queen on a rival.
  b: { rate: trick((t, w, m, e) => (mid(e) && w && m === 'QS' && t[0].card[1] !== 'S' ? 1 + t.findIndex((p) => p.seat === 0) + H.pointsIn(t) / 10 : 0)) },
  // Take the last points and shoot the moon.
  c: { from: 76, seeds: 8, tail: 1.8, len: 5, patch: () => ({ target: 100, scores: [21, 34, 18, 27] }), gap: (e) => (e.b.trick.length ? 0.5 : 1.6),
    rate: trick((t, w, m, e) => ( e.b.history.at(-1)?.moon === 0 && e.b.phase === 'scored' ? 1 + H.pointsIn(t) : 0)) },
};

export default video({
  hook: 'Dodge the hearts and the queen of spades',
  caption: 'Each heart costs a point and the queen of spades costs 13. Take them all and everyone else gets 26.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Stay low and let a rival take the hearts' },
    { take: 'b', cap: 'Stick a rival with the queen of spades' },
    { take: 'c', cap: 'Take every point to shoot the moon' },
  ],
  find: { moments: look(cfg, shots) },
});
