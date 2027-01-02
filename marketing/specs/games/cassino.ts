import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, press, film, look, span } from './shared/cards';
import * as K from 'repo/games/cassino/rules';
import { worthOf } from 'repo/games/cassino/bot';

/** The play the table offers first for a card. */
const offer = (s: any, card: any) => K.actsFor(s.hands[0], s.spots, 0, card).filter((a) => a.on.length)
  .map((a) => { const r = K.apply(s.spots, 0, a); return { a, g: a.build === undefined ? 100 + worthOf(r.took) : worthOf(r.used) }; })
  .sort((x, y) => y.g - x.g)[0]?.a;
const hand = (e: Ev) => `.z-hand [data-card="${e.mv[1].card}"]`;
const cfg = {
  seeds: 80, crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status,.cs-acts{display:none!important}',
  choose: async (s: any, seat: number, _: number, bot: any) => { const m = await bot(); const o = !seat && m[1]?.on?.length && offer(s, m[1].card); return o ? ['play', o] : m; },
  tap: hand,
  act: async (c: Cap, e: Ev) => { if (e.mv[1].on.length) await press(c, hand(e), 0.8); },
  gap: (e: Ev) => (e.seat && e.b.plays.at(-1).kind === 'take' ? 1.5 : 0.7),
};
const shot = film(cfg);
const last = (e: Ev) => e.b.plays.at(-1);
const on = (e: Ev) => e.a.spots.filter((s: any) => e.mv[1].on.includes(s.cards[0]));
const mine = (e: Ev) => !e.seat && e.mv[0] === 'play' && !e.end;

const shots: Record<string, Shot> = {
  // Take two cards that add up to mine.
  a: { n: 3, rate: (e) => {
    if (!mine(e) || e.mv[1].build || last(e).sweep || e.a.spots.length > 7) return 0;
    const w = span(e, 3);
    return w.length && e.a.hands[0].length >= 3 && w[2].a.hands[0].length >= 2 && on(e).length === 2 && on(e).every((s: any) => s.owner === null && s.value > 1 && s.value < K.value(e.mv[1].card)) && last(w[2]).kind === 'take' && !w[2].end ? 1 + last(w[2]).cards.length : 0;
  } },
  // Build a total and take it next turn.
  b: { n: 3, rate: (e) => {
    if (!mine(e) || !e.mv[1].build || on(e).length !== 1 || on(e)[0].owner !== null || e.mv[1].card[0] === 'A') return 0;
    const w = span(e, 3);
    if (!w.length || e.a.hands[0].length < 3 || w[2].end || last(w[1]).kind !== 'lay') return 0;
    return last(w[2]).kind === 'take' && last(w[2]).cards.includes(e.mv[1].card) ? 1 + e.mv[1].build : 0;
  } },
  // A last capture, then the scores.
  c: { back: 2, win: true, tail: 1.6, gap: (e) => (e.end ? 1.3 : e.seat && last(e).kind === 'take' ? 1.4 : 0.5), rate: (e) => (e.end && last(ev(e.r, e.seat ? e.i - 1 : e.i)).kind === 'take' && e.b.tally[0].cards > e.b.tally[1].cards ? e.b.tally[0].points - e.b.tally[1].points : 0) },
};

export default video({
  hook: 'Go fishing for cards on the table',
  caption: 'A two-player fishing game. The ten of diamonds is worth two points and every ace is worth one.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Take two cards that add up to yours' },
    { take: 'b', cap: 'Build a total now and take it later' },
    { take: 'c', cap: 'Most cards is worth three points' },
  ],
  find: { moments: look(cfg, shots) },
});
