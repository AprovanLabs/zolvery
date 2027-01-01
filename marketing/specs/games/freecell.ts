import { video, type Cap } from 'kit';
import { type Ev, type Shot, carry, film, look, win } from './shared/cards';
import * as F from 'repo/games/freecell/rules';
import { explore, pathTo } from 'repo/games/freecell/search';

let plan: any[] = [];
const pile = (p: number) => `[data-pile="${p}"]`;
const card = (c: Cap, e: Ev) => c.loc(`${pile(e.mv[1][0])} .z-card`).nth(-e.mv[1][2]);
const dest = (c: Cap, e: Ev) => (e.mv[1][1] < 8 && e.a.cols[e.mv[1][1]].length ? c.loc(`${pile(e.mv[1][1])} .z-card`).last() : c.loc(`${pile(e.mv[1][1])} .z-pile`));
const tall = (s: any) => Math.max(...s.cols.map((c: any) => c.length));
const homed = (e: Ev) => F.built(e.b) - F.built(e.a);

const cfg = {
  open: { settings: { level: 'easy' }, w: 480, auto: false }, seeds: 25, gap: (e: Ev) => 0.5 + Math.min(0.8, homed(e) * 0.12),
  choose: (s: any, _: number, i: number) => {
    if (!i) { const x = explore(s, 4000); plan = x.won ? pathTo(x.end) : []; }
    const m = plan[i];
    if (m && F.legal(s, m[0], m[1], m[2])) return ['play', m];
    for (let p = 0; p < 12; p++) { const c = F.cardAt(s, p); if (F.goesHome(s, c)) return ['play', [p, F.HOME + F.suit(c), 1]]; }
    return ['quit'];
  },
  tap: (e: Ev, c: Cap) => card(c, e),
  // Crop to the longest column seen in this stretch.
  async fit(c: Cap, M: any) {
    const B = await c.box('.fc-table'), col = await c.box('.fc-col'), k = await c.box('.fc-col .z-card');
    const most = Math.max(...M.r.hist.slice(M.at, M.at + M.n + 1).map((h: any) => tall(h.state)));
    const h = col.y - B.y + k.height + (most - 1) * k.width * 0.46 + 16;
    c.setClip({ x: B.x, y: B.y, width: B.width, height: Math.min(B.height, Math.max(h, 300)) });
  },
};
const shot = film(cfg);
const pull = (c: Cap, e: Ev, k: number) => carry(c, card(c, e), dest(c, e), e, k, 0.55, (s) => [s.cols, s.home]);
const parked = (e: Ev) => e.mv[1][1] >= 8 && e.mv[1][1] < 12;
const runs = (e: Ev) => e.mv[1][2] > 1 && e.mv[1][1] < 8;

const shots: Record<string, Shot> = {
  // Park cards in the free cells.
  a: { n: 4, gap: 0.3, act: pull, rate: (e) => { const w = win(e, 4); return w.length === 4 && e.i > 3 && e.i < 30 && parked(e) && w.every((f) => f.mv[0] === 'play' && tall(f.b) <= 9) ? w.filter(parked).length + w.reduce((n, f) => n + homed(f), 0) / 3 : 0; } },
  // Move whole runs at once.
  b: { n: 4, seeds: 80, gap: 0.3, act: pull, rate: (e) => {
    const w = win(e, 4);
    if (w.length < 4 || e.i <= 8 || !runs(e) || F.built(e.a) > 20) return 0;
    // Stay mid-game: few cards go home and the deal can't finish itself.
    if (homed({ a: e.a, b: w[3].b } as Ev) > 3 || !w.every((f) => f.mv[0] === 'play' && f.mv[1][1] < F.HOME && tall(f.b) <= 10 && !F.ready(f.b))) return 0;
    return w.filter(runs).reduce((n, f) => n + f.mv[1][2] + (f.a.cols[f.mv[1][1]].length ? 2 : 0), 0);
  } },
  // Send the rest home.
  c: { win: true, gap: 0.22, tail: 1.2, rate: (e) => (F.built(e.a) >= 30 && F.built(e.a) <= 40 && e.r.log.length - e.i >= 6 && e.r.log.length - e.i <= 14 ? [homed(e) + 10 - Math.abs(e.r.log.length - e.i - 10), e.i, 99] : 0) },
};

export default video({
  hook: 'Every card is face up from the start',
  caption: 'Classic FreeCell with four free cells to work with. There is a new deal every day.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Park a card in one of four free cells' },
    { take: 'b', cap: 'Move a whole run between columns' },
    { take: 'c', cap: 'Send all 52 cards home to win' },
  ],
  find: { moments: look(cfg, shots) },
});
