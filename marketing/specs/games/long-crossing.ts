import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, span } from './shared/cards';
import * as L from 'repo/games/long-crossing/rules';

const cfg = {
  seeds: 40, crop: ['.lc-table'], gap: 0.85,
  act: async (c: Cap, e: Ev) => { if (e.mv[0] === 'pour') await press(c, '.lc-cask .z-card', 0.7); },
  tap: (e: Ev, c: Cap) => c.loc('.lc-lane').nth(e.mv[1]).locator('.z-card').last(),
};
const shot = film(cfg);
const got = (e: Ev) => e.a.lanes[e.mv[1]][0];
const kind = (e: Ev) => L.kindOf(got(e));
const stride = (e: Ev) => e.mv[0] === 'take' && kind(e) === 'dune' && L.inStride(e.a, got(e));
const mid = (e: Ev, n: number) => { const w = span(e, n); return e.i >= 4 && w.length && !w.at(-1)!.end ? w : null; };

const shots: Record<string, Shot> = {
  // Climb dunes of one suit.
  a: { n: 4, rate: (e) => { const w = mid(e, 4); return w && e.mv[0] === 'take' && kind(e) === 'dune' && w.slice(1).every(stride) ? 1 + w.slice(1).reduce((n, f) => n + L.value(f.a.last), 0) : 0; } },
  // Pour a cask over a big dune, then find a well.
  b: { n: 3, rate: (e) => { const w = mid(e, 3); return w && e.mv[0] === 'pour' && w.slice(1).every((f) => f.mv[0] === 'take') ? L.cost(e.a, got(e)) + (w.some((f) => kind(f) === 'well') ? 5 : 0) : 0; } },
  // Arrive.
  c: { back: 3, win: true, gap: 0.65, tail: 1.5, rate: (e) => (e.end && span(e, 4, -3).every((f) => f.mv[0] === 'take') ? e.b.water : 0) },
};

export default video({
  hook: 'Cross a desert of 32 cards on 20 water',
  caption: 'Red cards are dunes that cost water and spades are wells. There is a new crossing every day.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Same-suit dunes cost only the difference' },
    { take: 'b', cap: 'Pour a cask to cover a costly dune' },
    { take: 'c', cap: 'Your score is the water you have left' },
  ],
  find: { moments: look(cfg, shots) },
});
