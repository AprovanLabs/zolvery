import { video } from 'kit';
import { type Ev, val } from './shared/cards';
import { cardOf, closed, hide, placeOf, table, trick } from './shared/jan1-tricks';

/** The highest card played before mine. */
const before = (t: any[]) => Math.max(...t.slice(0, placeOf(t)).map((p) => val(p.card)));
/** My cards when I played into the trick that `e` finished. */
const held = (t: any[], e: Ev): string[] => e.r.hist[e.i - (t.length - 1 - placeOf(t))].state.hands[0];
const mid = (e: Ev) => e.a.done.length >= 1 && e.a.done.length <= 3;

const { takes, find } = table({
  open: { settings: { length: 'three' } }, seeds: 80,
  css: hide('.z-bar', '.z-status', '.z-button'),
}, {
  // Beat a rival's card with a higher one of another suit.
  a: { rate: trick(closed, (t, w, m, e) => !w && mid(e) && placeOf(t) > 0 && val(m) > before(t) && t[0].card[1] !== m[1] && held(t, e).some((c) => val(c) < before(t))
    && 1 + val(m) + (new Set(t.map((p) => p.card[1])).size) * 3 + (before(t) >= 8 ? 5 : 0)) },
  // Nothing in hand matches or beats the top card, so the lowest goes.
  b: { rate: trick(closed, (t, w, m, e) => {
    if (!w || !mid(e) || !placeOf(t) || val(m) >= before(t)) return 0;
    const hand = held(t, e);
    if (hand.some((c) => val(c) >= before(t))) return 0;
    return 1 + (before(t) - val(m)) + hand.length * 2 + (val(cardOf(t, w)) >= 12 ? 3 : 0);
  }) },
  // On the last trick a rival holds the highest card.
  c: { open: { speed: 'fast' }, lead: 0.4, gap: (e) => (e.b.over ? 4 : e.b.trick.length ? 0.4 : 1.4),
    rate: (e) => {
      if (!e.b.over || e.a.over || e.end) return 0;
      const t = e.b.done.at(-1), m = val(cardOf(t.plays, 0)), top = val(cardOf(t.plays, t.winner));
      const prev = e.b.done.at(-2).plays, spent = val(cardOf(prev, 0)), back = prev.length - placeOf(prev);
      if (!t.winner || top - m < 3 || m > 5 || spent <= m || back > 2 || e.b.scores[0] > Math.min(...e.b.scores)) return 0;
      return [top - m + top + (spent - m) + (e.a.round ? 4 : 0), e.i - back, back + 1];
    } },
});

export default video({
  hook: 'Try to lose the last trick of the hand',
  caption: "Suits don't matter in Cucumber. Save a low card for the seventh trick, because whoever wins it takes penalty points.",
  takes,
  parts: [
    { take: 'a', cap: 'Beat the highest card with any suit' },
    { take: 'b', cap: "Can't beat it? Play your lowest card" },
    { take: 'c', cap: 'Save a low card for the last trick' },
  ],
  find,
});
