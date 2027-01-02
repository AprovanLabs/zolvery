import { video } from 'kit';
import { type Ev, val } from './shared/cards';
import { finished, hide, pace, placeOf, table, trick } from './shared/jan1-tricks';
import * as D from 'repo/games/dehla-pakad/rules';

const caught = (x: any) => x.before.length + x.plays.filter((p: any) => D.isTen(p.card)).length;

const { takes, find } = table({
  open: { settings: { hands: '1' }, speed: 'fast' }, seeds: 60,
  // The pile shows who is on a streak, so the row of seats can go.
  crop: ['.z-bar', '.z-table', '.z-hand'], css: hide('.z-status', '.z-seats'),
}, {
  // Out of the suit led, set trump.
  a: { gap: pace(0.7, 2.2),
    rate: trick(finished, (t, w, m, e) => !e.a.dealt && e.b.maker === 0 && !w && t[0].card[1] === 'H' && m[1] === 'D' && m[0] !== 'T'
      && 1 + val(t[0].card) + (e.a.history.length > 4 ? 6 : 0) + placeOf(t) * 2) },
  // Win one trick with its last card, then the next, and sweep up a pile with tens in it.
  b: { seeds: 150, lead: 0.4, gap: (e: Ev) => (e.b.trick.length ? 0.45 : e.b.lastTrick.took ? 1.45 : 1.35),
    rate: (e) => {
      const x = finished(e);
      if (!x || x.winner || !x.took || x.streak !== 0 || e.b.phase !== 'play' || !caught(x) || e.b.tens[0].length > 2) return 0;
      const was = e.a.lastTrick.plays;
      if (placeOf(was) !== 3 || e.a.dealt * 4 > e.a.history.length - 8) return 0;
      return [caught(x) * 10 + Math.min(x.took, 6) * 3 + (was.some((p: any) => D.isTen(p.card)) ? 5 : 0), e.i - 4, 5];
    } },
  // Catch the last of the four tens and finish the hand.
  c: { seeds: 300, lead: 0.4, crop: ['.z-bar', '.z-table'], tap: () => null, gap: pace(0.45, 3.3),
    rate: trick(finished, (t, w, m, e, x) => e.end && e.b.scored.kot && !e.b.scored.winner && !(w % 2)
      && 1 + caught(x) * 5 + x.took + (w ? 0 : 6) + (x.streak === w ? 8 : 0)) },
});

export default video({
  hook: 'Win two tricks in a row to take the pile',
  caption: 'Team up with a partner in this Indian card game, where only the four tens count.',
  takes,
  parts: [
    { take: 'a', cap: 'Out of hearts? Diamonds become trump' },
    { take: 'b', cap: 'Win again to sweep up the pile' },
    { take: 'c', cap: 'Catch all four tens for double points' },
  ],
  find,
});
