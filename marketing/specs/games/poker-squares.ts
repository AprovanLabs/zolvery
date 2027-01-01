import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, carry, film, look } from './shared/cards';
import * as P from 'repo/games/poker-squares/rules';

const cell = (c: Cap, e: Ev) => c.loc('.ps-cell').nth(e.mv[1]);
const cfg = { seeds: 80, crop: ['.z-table'], gap: 0.7, tap: (e: Ev, c: Cap) => cell(c, e) };
const shot = film(cfg);
const row = (e: Ev) => (e.mv[1] / 5) | 0, col = (e: Ev) => 5 + (e.mv[1] % 5);
const hand = (s: any, l: number) => P.handOf(P.cardsIn(s.grid, l));
const gain = (e: Ev, l: number) => P.pointsIn(e.b.grid, l) - P.pointsIn(e.a.grid, l);
const sum = (e: Ev, n: number) => P.total(e.r.hist[e.i + n].state.grid) - P.total(e.a.grid);

const shots: Record<string, Shot> = {
  // Build sets across the rows.
  a: { n: 4, gap: 0.6, act: (c: Cap, e: Ev, k: number) => (k < 2 ? carry(c, '.ps-next [data-card]', cell(c, e), e, k) : false),
    rate: (e) => (e.i >= 8 && e.i <= 13 && gain(e, row(e)) && [0, 1, 2, 3].filter((k) => gain(ev(e.r, e.i + k), row(ev(e.r, e.i + k)))).length >= 3 ? sum(e, 4) : 0) },
  // One card finishes a flush down and a full house across.
  b: { back: 2, gap: (e, k) => (k === 2 ? 1.6 : 0.7), rate: (e) => (e.i < 24 && hand(e.b, col(e)) === 5 && hand(e.b, row(e)) === 6 && gain(e, row(e)) ? 1 + sum(ev(e.r, e.i - 2), 2) : 0) },
  // The last cards pass 100.
  c: { back: 4, win: true, gap: 0.6, tail: 1.4, rate: (e) => (e.end && P.total(e.r.hist[e.i - 4].state.grid) < 100 ? P.total(e.b.grid) + sum(e, 1) : 0) },
};

export default video({
  hook: 'Make ten poker hands from 25 cards',
  caption: 'Every row and column of the grid is a poker hand. Everyone gets the same 25 cards each day.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Line up matching ranks across a row' },
    { take: 'b', cap: 'One card makes a flush and a full house' },
    { take: 'c', cap: 'Reach 100 points to win' },
  ],
  find: { moments: look(cfg, shots) },
});
