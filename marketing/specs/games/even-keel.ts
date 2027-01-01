import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, tricks } from './shared/cards';
import * as K from 'repo/games/even-keel/rules';

const cfg = {
  open: { count: 4 }, seeds: 40, crop: ['.k-table', '.z-hand'], css: '.k-hand .z-private-head,.k-left,.z-rolehead-text .z-status{display:none!important}',
  gap: (e: Ev) => (e.b.trick.length ? 0.6 : 1.7),
};
const shot = film(cfg);
const get = (e: Ev) => (e.mv[0] === 'play' && !e.b.trick.length && e.a.roles[0] === 'crew' ? e.b.done.at(-1) : null);
const off = (t: any[], p: any) => p.card[1] !== t[0].card[1];

const shots: Record<string, Shot> = {
  // My last card lands the total in range.
  a: { rate: tricks(get, (t, w, m, e, x) => (e.a.done.length >= 1 && e.a.done.length < 6 && K.isSteady(x) && t.at(-1).seat === 0 && e.b.phase === 'play' ? 1 + (K.inRange(K.total(t.slice(0, -1)), x.range) ? 0 : 2) : 0)) },
  // The stowaway tips a trick.
  b: { rate: tricks(get, (t, w, m, e, x) => { const s = e.a.roles.indexOf('stowaway'), p = t.find((p) => p.seat === s); return !K.isSteady(x) && e.b.phase === 'play' && t[0].seat ? 1 + (t.at(-1).seat === s ? 2 : 0) + (off(t, p) ? 2 : 0) : 0; }) },
  // Vote out the stowaway.
  c: { win: true, tail: 2, gap: 0.3, crop: ['.z-rolehead-text', '.z-roster'], extra: 80, css: '.z-rolecard.z-rolecard{display:none!important}',
    act: async (c: Cap, e: Ev) => { await press(c, c.loc('.z-roster > li').nth(e.mv[1]).locator('.z-roster-seat'), 1); },
    tap: () => '.z-controls .z-button',
    rate: (e) => (e.end && !e.seat && e.mv[0] === 'vote' && e.mv[1] === e.b.outcome.named && e.b.outcome.side === 'crew' ? 1 : 0) },
};

export default video({
  hook: 'One player is secretly tipping the ship',
  caption: 'A hidden-role card game for 3 to 5 players. Keep each trick in range or vote out the stowaway.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Keep the trick total in the safe range' },
    { take: 'b', cap: 'The stowaway tries to tip it over' },
    { take: 'c', cap: 'Vote out the stowaway to win' },
  ],
  find: { moments: look(cfg, shots) },
});
