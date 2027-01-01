import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, span } from './shared/cards';
import { CARDS, aimOf } from 'repo/games/gate-and-gorge/cards';

const inHand = (c: Cap, e: Ev) => c.loc('.gorge-hand .z-card').nth(e.a.sides[0].hand.indexOf(e.mv[1].card));
const cfg = {
  seeds: 20, open: { room: 600 }, crop: ['.z-lanes', '.gorge-hand'], css: '.z-card-note,.z-battle-action{display:none!important}',
  act: async (c: Cap, e: Ev) => { if (e.mv[0] === 'play') await press(c, inHand(c, e), 0.45); },
  tap: (e: Ev, c: Cap) => (e.mv[0] === 'play' && e.mv[1].lane !== undefined ? c.loc(`.z-lane-place[data-side="${aimOf(e.mv[1].card) === 'across' ? 'far' : 'near'}"]`).nth(e.mv[1].lane) : '.z-lane-side:last-child .z-lane-value'),
  gap: (e: Ev) => (e.mv[0] === 'advance' ? 1.2 : 0.6),
};
const shot = film(cfg);
const push = (e: Ev) => (e.mv[0] === 'advance' ? e.b.last.push : []);
const hit = (e: Ev) => push(e).reduce((n: number, p: any) => n + p.hit, 0);
const ally = (e: Ev) => e.mv[0] === 'play' && CARDS[e.mv[1].card].grit !== undefined;
const turn = (e: Ev, n: number) => { const w = span(e, n, 1 - n); return !e.seat && e.mv[0] === 'advance' && w.every((f) => !f.seat) && w.length ? w : null; };

/** Close on the bridges, tapping where each play lands. */
const near = { crop: ['.z-lanes'], act: null, tap: (e: Ev, c: Cap) => (e.mv[0] === 'play' ? c.loc(`.z-lane-place[data-side="${aimOf(e.mv[1].card) === 'across' ? 'far' : 'near'}"]`).nth(e.mv[1].lane ?? 1) : '.z-lane-side:last-child .z-lane-value') };

const shots: Record<string, Shot> = {
  // Put down an ally, then advance.
  a: { back: 1, rate: (e) => { const w = turn(e, 2); return w && !e.end && e.a.turns >= 2 && e.a.turns < 10 && ally(w[0]) && hit(e) >= 2 ? hit(e) + push(e).filter((p: any) => p.hit).length : 0; } },
  // Clash with the allies across.
  b: { ...near, back: 1, rate: (e) => { const w = turn(e, 2); const n = push(e).filter((p: any) => p.clash).length; return w && !e.end && w[0].mv[0] === 'play' && n ? n * 3 + e.a.sides[1].lanes.filter((x: any, i: number) => x && !e.b.sides[1].lanes[i]).length * 2 : 0; } },
  // Break the gate.
  c: { ...near, back: 1, win: true, tail: 1.4, rate: (e) => { const w = turn(e, 2); return w && e.end && e.b.sides[1].gate <= 0 ? 1 + hit(e) : 0; } },
};

export default video({
  hook: 'Send allies across three bridges',
  caption: 'A two-player card battle. Pick a deck of 16 cards or build your own, then break the gate on the other side.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Allies on open bridges hit the gate' },
    { take: 'b', cap: 'Allies facing each other clash' },
    { take: 'c', cap: 'Break their gate to win' },
  ],
  find: { moments: look(cfg, shots) },
});
