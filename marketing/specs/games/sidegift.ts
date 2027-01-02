import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, val } from './shared/cards';
import * as S from 'repo/games/sidegift/rules';

const deal = (e: Ev) => (e.b.round > e.a.round ? e.b.before : e.b);
const pickOf = (e: Ev) => deal(e).picks.at(-1);
const at = (e: Ev) => `.g-place[data-at="${pickOf(e).at}"] .z-card`;
const cfg = {
  seeds: 80, crop: ['.g-table'], gap: (e: Ev) => (e.seat ? 0.9 : 0.8),
  act: async (c: Cap, e: Ev) => {
    await c.loc(at(e)).first().evaluate((el: Element) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })));
    await press(c, at(e), 0.9);
  },
  tap: at,
};
const shot = film(cfg);
/** What the card did to a seat's suit: [before, after]. */
const hit = (e: Ev, seat: number) => {
  const p = pickOf(e), k = S.suitIndex(e.a.ring[p.seat === seat ? p.at : p.gift]);
  return [S.totals(e.a)[seat][k], S.totals(deal(e))[seat][k]];
};
const bust = (e: Ev, seat: number) => { const [x, y] = hit(e, seat); return x <= 15 && y > 15 ? x : 0; };
const mid = (e: Ev) => !e.seat && e.a.picks.length >= 2 && e.a.picks.length <= 4;

const shots: Record<string, Shot> = {
  a: { n: 2, rate: (e) => (mid(e) && e.a.round === 0 && !bust(e, 0) && !bust(e, 1) && hit(e, 0)[1] <= 15 ? val(e.mv[1]) + val(e.a.ring[pickOf(e).gift]) : 0) },
  b: { n: 2, from: 100, rate: (e) => (mid(e) && !bust(e, 0) && hit(e, 0)[1] <= 15 && bust(e, 1) ? bust(e, 1) * 2 + val(e.mv[1]) : 0) },
  c: { back: 1, win: true, tail: 1.2, crop: ['.z-seats', '.g-table'], rate: (e) => {
    if (!e.end || e.seat) return 0;
    const [x, y] = hit(e, 0);
    return y <= 15 ? 1 + y + (bust(e, 1) ? 10 : 0) : 1;
  } },
};

export default video({
  hook: 'Every card you take gives one away',
  caption: 'Sidegift is a two-player game. Fill each suit up to 15 and hand your opponent the card that busts them.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Your opponent gets the next card over' },
    { take: 'b', cap: 'Push their suit past 15 to bust it' },
    { take: 'c', cap: 'The higher total after two rounds wins' },
  ],
  find: { moments: look(cfg, shots) },
});
