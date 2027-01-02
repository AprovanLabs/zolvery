import { video } from 'kit';
import { type Ev, val } from './shared/cards';
import { cardOf, closed, hide, placeOf, table, trick } from './shared/jan1-tricks';

/** A hand won with a six, after taking the fourth trick with a high card. Both later parts film it. */
const six = (s: any, a: any) => {
  const won = s.history.at(-1), [fourth, last] = s.done.slice(3);
  if (won.seat || won.card[0] !== '6' || s.scores[0] >= s.goal) return 0;
  const high = cardOf(fourth.plays, 0);
  return 1 + last.plays.slice(1).reduce((n: number, p: any) => n + val(p.card), 0) + val(high) + (fourth.plays[0].seat ? 10 : 0)
    + fourth.plays.filter((p: any) => p.card[1] === high[1]).length * 3 + (a.hand ? 6 : 0);
};

const { takes, find } = table({
  open: { settings: { goal: 'ten' } }, seeds: 60, max: 200,
  css: hide('.z-bar', '.z-status', '.z-button'),
}, {
  // Give an early trick away with a card of another suit.
  a: { rate: trick(closed, (t, w, m, e) => w && e.a.done.length <= 1 && placeOf(t) > 0 && m[1] !== t[0].card[1] && val(m) >= 8
    && 1 + val(cardOf(t, w)) + val(m) / 2 + (e.a.hand ? 4 : 0) + (e.a.hands[0].some((c: string) => c[0] === '6' || c[0] === '7') ? 3 : 0)) },
  // Take the fourth trick with a high card and keep a low one.
  b: { seeds: 120, rate: trick(closed, (t, w, m, e) => {
    if (w || e.a.done.length !== 3) return 0;
    const next = e.r.hist[e.i + 2]?.state;
    return next?.over ? six(next, e.a) : 0;
  }) },
  // Lead a six on the last trick and win it.
  c: { open: { speed: 'fast' }, lead: 0.8, gap: 4.1, seeds: 120,
    rate: (e) => {
      return e.b.over && !e.a.over ? six(e.b, e.a) : 0;
    } },
});

export default video({
  hook: 'Win the last trick with a six for 3 points',
  caption: 'Only the fifth trick scores in this Ghanaian card game, and winning it with a six pays triple.',
  takes,
  parts: [
    { take: 'a', cap: 'The first four tricks score zero' },
    { take: 'b', cap: 'Take the lead for the last trick' },
    { take: 'c', cap: 'No one has that suit, so your six wins' },
  ],
  find,
});
