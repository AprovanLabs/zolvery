import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, span } from './shared/cards';
import { ITEMS } from 'repo/games/oven-hours/cards';
import { gained } from 'repo/games/oven-hours/rules';

const offer = (c: Cap, e: Ev) => c.loc('.oh-offer').nth(e.mv[1]);
const cfg = {
  open: { w: 660, dpr: 1.8, settings: { level: 'easy' } }, seeds: 40, crop: ['.z-stats', '.oh-table', '.oh-shelf'], css: '.oh-next{display:none!important}', gap: 0.9,
  act: async (c: Cap, e: Ev) => { await press(c, offer(c, e), 0.45); },
  tap: (e: Ev, c: Cap) => offer(c, e),
};
const shot = film(cfg);
const kind = (e: Ev) => (e.mv[0] === 'buy' ? ITEMS[e.a.shelf[e.mv[1]]].kind : '');
const buys = (w: Ev[]) => w.length > 0 && w.every((e) => e.mv[0] === 'buy');

const shots: Record<string, Shot> = {
  // Buy tools for coins.
  a: { n: 2, rate: (e) => { const w = span(e, 2); return e.i >= 1 && e.i <= 4 && buys(w) && w.every((f) => kind(f) === 'tool') ? w[1].b.coins : 0; } },
  // Buy recipes for points.
  b: { n: 2, rate: (e) => { const w = span(e, 2); return e.i >= 5 && e.i <= 9 && buys(w) && w.every((f) => kind(f) === 'recipe') && w[1].b.hand.length <= 6 ? gained(w[0].b) + gained(w[1].b) : 0; } },
  // Beat the target.
  c: { back: 1, tail: 1.6, rate: (e) => (e.end && buys(span(e, 2, -1)) && e.b.score > e.b.par ? gained(e.b) : 0) },
};

export default video({
  hook: 'Build a bakery deck in 14 turns',
  caption: 'A solo deckbuilder. Buy tools early for coins, then recipes for points before closing time.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Buy tools to earn more coins' },
    { take: 'b', cap: 'Recipes score every time you draw them' },
    { take: 'c', cap: 'Beat the target by closing time' },
  ],
  find: { moments: look(cfg, shots) },
});
