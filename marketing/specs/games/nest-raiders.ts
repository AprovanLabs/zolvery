import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, press, film, look, span } from './shared/cards';
import * as N from 'repo/games/nest-raiders/rules';

const card = (c: Cap, e: Ev) => c.loc('.nr-hand .z-card').nth(e.a.hands[0].indexOf(e.mv[1].card));
const cfg = {
  seeds: 60, crop: ['.nr-table', '.nr-hand'], css: '.nr-hint,.nr-actions{display:none!important}', gap: 0.9,
  act: async (c: Cap, e: Ev) => { await press(c, card(c, e), 0.5); },
  tap: (e: Ev, c: Cap) => (e.mv[1].at !== undefined ? c.loc('.nr-nest').first().locator('.nr-cell').nth(e.mv[1].kind ?? 3) : card(c, e)),
};
const shot = film(cfg);
const L = (e: Ev) => e.b.last;
const gain = (e: Ev) => N.score(e.b.nests[0]) - N.score(e.a.nests[0]);
const calm = (e: Ev) => L(e).at !== 0 && !e.end;

const shots: Record<string, Shot> = {
  // Finish a hoard.
  a: { n: 3, rate: (e) => { const w = span(e, 3); return !e.seat && e.i >= 4 && e.i < 14 && L(e).hoard && !N.isRaid(L(e).card) && calm(w[1]) && !L(w[2]).weave && gain(w[2]) > 0 ? 1 + gain(e) + gain(w[2]) : 0; } },
  // Steal from a rival.
  b: { n: 2, gap: (e, k) => (k ? 0.8 : 1.6), rate: (e) => (!e.seat && e.i >= 6 && L(e).card === 'snatch' && !L(e).blocked && calm(ev(e.r, e.i + 1)) ? 1 + gain(e) : 0) },
  // The last play.
  c: { back: 2, win: true, tail: 1.3, gap: 0.7, rate: (e) => { if (!e.end) return 0; const f = ev(e.r, e.i - 1); return !L(e).blocked && L(e).at !== 0 && !L(f).weave && gain(f) >= 3 ? gain(f) + N.score(e.b.nests[0]) / 10 : 0; } },
};

export default video({
  hook: 'Gather trinkets and raid rival nests',
  caption: 'A ten-round card game for 2 to 4 players. Build your nest higher to make every hoard worth more.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Three of a kind make a safe hoard' },
    { take: 'b', cap: 'Snatch a loose trinket from a rival' },
    { take: 'c', cap: 'The richest nest after 10 rounds wins' },
  ],
  find: { moments: look(cfg, shots) },
});
