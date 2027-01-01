import { video } from 'kit';
import { type Ev, type Shot, film, look } from './shared/cards';
import * as E from 'repo/games/euchre/rules';

const cfg = {
  seeds: 30, max: 500, stop: (m: any) => m.state.hand > 4,
  crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status,.u-panel .z-button{display:none!important}',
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
const suit = (e: Ev, c: any) => E.RULES[e.a.trump].suit(c);
const early = (e: Ev) => !e.a.alone && e.a.history.length < 12;

const shots: Record<string, Shot> = {
  // Trump a rival's high card.
  a: { rate: trick((t, w, m, e) => (early(e) && !w && t[0].seat && suit(e, t[0].card) !== e.a.trump && suit(e, m) === e.a.trump && m[0] !== 'J' ? 1 + val(t[0].card) : 0)) },
  // The jack of trump beats the ace of trump.
  b: { rate: trick((t, w, m, e) => (early(e) && !w && m === 'J' + e.a.trump ? 1 + (t.some((p) => p.seat % 2 && p.card === 'A' + e.a.trump) ? 5 : 0) + t.filter((p) => suit(e, p.card) === e.a.trump).length + (t[0].seat ? 1 : 0) : 0)) },
  // Go alone and take all five.
  c: { seeds: 80, tail: 1.8, len: 5.2, gap: (e) => (e.b.trick.length ? 0.45 : 1.5),
    rate: trick((t, w, m, e) => (e.b.scored?.alone && e.b.scored.maker === 0 && e.b.scored.took === 5 ? 1 + (e.end ? 1 : 0) : 0)) },
};

export default video({
  hook: 'In euchre the jack of trump beats all',
  caption: 'Choose trump with your partner and take at least three of the five tricks to score.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Any trump beats the suit that was led' },
    { take: 'b', cap: 'Your jack takes their ace of trump' },
    { take: 'c', cap: 'Go alone and take all five for 4 points' },
  ],
  find: { moments: look(cfg, shots) },
});
