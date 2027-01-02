import { video } from 'kit';
import type { Ev } from './shared/cards';
import { cardOf, closed, hide, table } from './shared/jan1-tricks';
import * as S from 'repo/games/sedma/rules';

/** Scores each finished trick and films it from card `skip` on, through any move that ends it. */
const trick = (f: (t: any[], x: any, e: Ev) => any, skip = 1) => (e: Ev) => {
  const x = closed(e);
  if (!x || x.winner) return 0;
  const sc = f(x.plays, x, e);
  if (!(sc > 0)) return 0;
  const n = x.plays.length + (e.mv[0] === 'stop' ? 1 : 0);
  return [sc, e.i - n + 1 + skip, n - skip];
};
const early = (t: any[], e: Ev) => t.length === 2 && t[0].seat === 1 && e.b.stock.length > 0 && e.b.taken[0] < 50 && e.b.taken[1] < 50 && cardOf(t, 0)[1] !== t[0].card[1];
const scored = (e: Ev) => (e.a.taken[0] + e.a.taken[1] ? 5 : 0);

const { takes, find } = table({
  open: { count: 2, settings: { goal: 'one' } }, seeds: 80,
  css: hide('.z-status', '.z-controls'),
  gap: (e: Ev) => (e.b.trick.length ? (S.deciding(e.b) ? 0.1 : 1.1) : 1.75),
  tap: (e: Ev) => (e.mv[0] === 'play' ? `.z-hand [data-card="${e.mv[1]}"]` : null),
}, {
  // Match the rank the rival led.
  a: { rate: trick((t, x, e) => early(t, e) && t[1].card[0] === t[0].card[0] && S.worth(t[0].card) && 1 + x.points + scored(e), 0) },
  // Take the rival's ace or ten with a seven.
  b: { lead: 0.6, rate: trick((t, x, e) => early(t, e) && t[1].card[0] === '7' && S.worth(t[0].card) && 1 + scored(e) + (t[0].card[0] === 'A' ? 3 : 0) + e.a.taken[0] / 10 + e.a.taken[1] / 10, 0) },
  // Carry the trick on to win it back, and reach 50.
  c: { seeds: 200, lead: 0.4, gap: (e) => (e.b.trick.length ? (S.deciding(e.b) ? (e.b.leader ? 0.1 : 0.9) : 0.6) : 1.75),
    rate: trick((t, x, e) => {
      if (t.length !== 4 || t[0].seat || t[2].card[0] !== 'T' || x.points !== 40 || !S.matches(t[1].card, t[0].card) || e.b.over || e.a.taken[0] >= 50 || e.b.taken[0] < 50) return 0;
      return 1 + x.points + e.a.taken[1] / 2 + (S.worth(t[3].card) ? 10 : 0) + (e.mv[0] === 'play' ? 20 : 0);
    }, 0) },
});

export default video({
  hook: "Match the first card's rank to win the trick",
  caption: 'In this Czech card game, each ace and ten is worth 10 points. Sevens beat anything.',
  takes,
  parts: [
    { take: 'a', cap: 'The last card of that rank takes it' },
    { take: 'b', cap: 'A seven beats any card on the table' },
    { take: 'c', cap: 'Another ten wins back 40 points' },
  ],
  find,
});
