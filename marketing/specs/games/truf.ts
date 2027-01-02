import { video } from 'kit';
import { type Ev, press, val } from './shared/cards';
import { cardOf, finished, hide, pace, placeOf, table, trick } from './shared/jan1-tricks';
import * as T from 'repo/games/truf/rules';

const mid = (e: Ev) => e.a.history.length >= 8 && e.a.history.length < 40;

const { takes, find } = table({
  open: { settings: { hands: '1' } }, seeds: 40,
  css: hide('.z-status'),
  gap: pace(0.75, 1.9),
}, {
  // Bid with a card and see every bid turned up.
  a: { lead: 0.5, gap: 2.1,
    rate: (e) => (e.mv[0] === 'bid' && e.b.phase === 'play' && !e.seat && !e.b.top && e.b.mode === 'chase' ? 1 + T.sum(e.b.bids) + (e.b.bids[0] <= 7 ? 5 : 0) + new Set(e.b.bids).size : 0),
    act: async (c: any, e: Ev, k: number) => {
      await press(c, `.z-hand [data-card="${e.mv[1]}"]`, 1.1);
      const go = c.btn(/^Confirm/);
      await press(c, go, 0);
      c.mark('m' + k);
      await c.until(async () => (await c.state()).phase === 'play', 2000);
      return true;
    } },
  // Chasing: win with a trump over a rival's hidden one.
  b: { rate: trick(finished, (t, w, m, e) => {
    const tr = e.a.trump;
    if (e.a.mode !== 'chase' || w || !mid(e) || m[1] !== tr || t[0].card[1] === tr) return 0;
    const hidden = t.slice(0, placeOf(t)).filter((p) => p.card[1] === tr).length;
    return 1 + val(m) + hidden * 15 + (e.a.tricks[0] >= e.a.bids[0] ? 10 : 0);
  }) },
  // Dodging: stay under the bid and take the most points.
  c: { open: { speed: 'fast' }, seeds: 80, lead: 0.4, gap: pace(0.5, 3.2),
    rate: trick(finished, (t, w, m, e) => {
      if (!e.end || e.a.mode !== 'dodge' || !w || !e.won) return 0;
      const ch = e.b.scored.change;
      return ch[0] >= 2 ? ch[0] * 5 + (m[1] === t[0].card[1] ? 8 : 0) + (val(cardOf(t, w)) - val(m)) / 3 + (t[0].seat ? 2 : 0) : 0;
    }) },
});

export default video({
  hook: 'Secret bids decide if you chase or dodge',
  caption: 'In this Indonesian card game, everyone chases tricks if the bids add up to more than 13 and dodges them below that.',
  takes,
  parts: [
    { take: 'a', cap: 'Bid secretly with one of your cards' },
    { take: 'b', cap: 'If bids total over 13, chase tricks' },
    { take: 'c', cap: 'Under 13, you score by losing tricks' },
  ],
  find,
});
