import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, span } from './shared/cards';
import * as F from 'repo/games/ones-and-fives/rules';

const cfg = {
  open: { count: 2, auto: false, settings: { rounds: '5' } }, seeds: 80, crop: ['.z-seats', '.f-tray', '.f-acts'], css: '.z-status,.f-foot{display:none!important}',
  act: async (c: Cap, e: Ev) => {
    let on: number[] = [];
    const want: number[] = e.mv[1], d: number[] = e.a.dice;
    const order = F.combo(d) ? [...want].sort((x, y) => Number(F.usable(d, x) && [1, 5].includes(d[x])) - Number([1, 5].includes(d[y]))) : want;
    for (const i of order) if (!on.includes(i)) { on = F.toggle(d, on, i); await press(c, c.loc('.f-dice .z-die').nth(e.a.kept.length + i), 0.3); }
  },
  tap: (e: Ev, c: Cap) => c.loc('.f-acts .z-button').nth(e.mv[0] === 'bank' ? 1 : 0),
  gap: (e: Ev) => (e.b.dice.length ? 0.8 : 1.4),
};
const shot = film(cfg);
const pts = (e: Ev) => F.score(e.mv[1].map((i: number) => e.a.dice[i]));
const mine = (e: Ev, n: number) => { const w = span(e, n); return w.length && w.every((f) => !f.seat && f.a.dice.length) && e.a.round > 1 ? w : null; };

const shots: Record<string, Shot> = {
  a: { n: 3, rate: (e) => { const w = mine(e, 3); return w && w[0].a.rolls === 1 && w[0].mv[1].length <= 2 && w[1].b.dice.length && w[2].mv[0] === 'bank' && w.every((f) => f.mv[1].length <= 3) ? w[2].b.last.banked : 0; } },
  b: { n: 2, rate: (e) => { const w = mine(e, 2); return w && w[0].b.dice.length && !w[1].b.dice.length && w[1].b.last.bust && w[1].b.last.dice.length >= 2 ? w[1].b.last.lost : 0; } },
  c: { back: 1, win: true, tail: 0.8, rate: (e) => (!e.seat && e.mv[0] === 'bank' && e.a.rolls >= 2 && e.a.round >= 3 && e.b.last.kept.length >= 4 ? e.b.last.banked + pts(e) : 0) },
};

export default video({
  hook: 'Six dice and one turn to push your luck',
  caption: 'Three 1s score 1,000 and a straight from 1 to 6 is worth 1,500. Play alone or with up to three friends.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Keep scoring dice and roll the rest' },
    { take: 'b', cap: 'A scoreless roll costs you the turn' },
    { take: 'c', cap: 'Bank a big turn while you can' },
  ],
  find: { moments: look(cfg, shots) },
});
