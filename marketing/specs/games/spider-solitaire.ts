import { video, type Cap } from 'kit';
import { type Ev, type Shot, ev, carry, film, look, win } from './shared/cards';
import * as S from 'repo/games/spider-solitaire/rules';

const card = (c: Cap, p: number, n = 1) => c.loc(`[data-pile="${p}"] .z-card`).nth(-n);
const cleared = (e: Ev) => e.b.home.length > e.a.home.length;
const flipped = (e: Ev) => e.mv[0] === 'play' && e.b.down[e.mv[1][0]] < e.a.down[e.mv[1][0]];
const tall = (s: any, i: number) => {
  const d = s.down[i], u = Math.max(0, S.runOf(s.cols[i], d) - 1), m = Math.max(0, s.cols[i].length - d - 1 - u);
  const left = 3.8 - d * 0.14, cl = (x: number, a: number) => Math.min(0.48, Math.max(a, x));
  const su = cl(left / Math.max(1, m + u), 0.38), sm = cl((left - u * su) / Math.max(1, m), 0.3);
  return d * 0.14 + m * sm + u * su;
};
const cols = (w: Ev[]) => w.flatMap((e) => e.mv[1].slice(0, 2));
const wide = (w: Ev[]) => Math.max(...cols(w)) - Math.min(...cols(w));

/** Crops to the columns in play, or to the whole table. */
const fit = (near: boolean, home = false) => async (c: Cap, M: any) => {
  const B = await c.box('.sp-table'), k = await c.box('.sp-col .z-card'), first = await c.box('[data-pile="0"]'), last = await c.box('[data-pile="9"]');
  const w = win(ev(M.r, M.at), M.n), step = (last.x - first.x) / 9;
  let lo = 0, hi = 9;
  if (near) { lo = Math.min(...cols(w)); hi = Math.max(...cols(w)); if (home) hi = 9; while (hi - lo < 5) { if (lo > 0 && (hi === 9 || lo % 2)) lo--; else hi++; } }
  let most = 1;
  for (const h of M.r.hist.slice(M.at, M.at + M.n + 1)) for (let i = lo; i <= hi; i++) most = Math.max(most, tall(h.state, i));
  const y = near && !home ? first.y - 10 : B.y, x = near ? first.x + lo * step - 6 : B.x;
  const width = home ? B.x + B.width - x : near ? (hi - lo) * step + first.width + 12 : B.width;
  c.setClip({ x, y, width, height: first.y - y + k.height + most * k.width + 14 });
};

const cfg = {
  open: { settings: { size: 'short', suits: '1' }, w: 760, h: 1000, room: 700, dpr: 2.6 }, seeds: 100, fit: fit(true), css: '.z-controls{display:none!important}',
  choose: (s: any) => { const m = S.planned(s); return !m ? ['quit'] : m[2] ? ['play', m] : ['deal']; },
  tap: (e: Ev, c: Cap) => card(c, e.mv[1][0], e.mv[1][2]),
  gap: (e: Ev) => (cleared(e) ? 1.1 : 0.45),
};
const shot = film(cfg);
const pull = (c: Cap, e: Ev, k: number) => carry(c, card(c, e.mv[1][0], e.mv[1][2]), card(c, e.mv[1][1]), e, k, 0.55, (s) => s.cols);
const ok = (w: Ev[], n: number) => w.length === n && w.every((e) => e.mv[0] === 'play' && e.a.cols[e.mv[1][1]].length);
const lead = (e: Ev) => { const [f, , n] = e.mv[1]; const col = e.a.cols[f]; return S.rank(col[col.length - n]); };

const shots: Record<string, Shot> = {
  // Stack cards in order, starting with a seven on an eight.
  a: { n: 4, gap: 0.35, act: pull, rate: (e) => { const w = win(e, 4); return e.i > 2 && ok(w, 4) && lead(e) === 6 && wide(w) <= 5 && !w.some(cleared) ? 1 + w.filter(flipped).length + w.reduce((n, f) => n + f.mv[1][2], 0) / 4 : 0; } },
  // Finish a run and it leaves the table.
  b: { back: 2, n: 4, act: (c: Cap, e: Ev, k: number) => (k === 2 ? pull(c, e, k) : false), rate: (e) => { if (e.i < 2 || !cleared(e)) return 0; const w = win(ev(e.r, e.i - 2), 4); if (!ok(w, 4)) return 0; const left = w[3].b.cols.filter((c: any, i: number) => c.length && i >= Math.min(...cols(w)) && i <= Math.max(...cols(w))).length; return ok(w, 4) && wide(w) <= 6 && left >= 4 && w.filter(cleared).length === 1 ? 10 - Math.abs(e.mv[1][2] - 4) : 0; } },
  // The last run.
  c: { back: 3, seeds: 300, win: true, tail: 0.3, len: 3.2, fit: fit(true, true), gap: (e: Ev) => (e.end ? 0.6 : cleared(e) ? 1 : 0.7), rate: (e) => { if (!e.end) return 0; const w = win(ev(e.r, e.i - 3), 4); return ok(w, 4) && Math.min(...cols(w)) >= 3 && Math.max(...w.flatMap((f) => f.a.cols.map((c: any) => c.length))) <= 11 ? 10 - Math.abs(e.mv[1][2] - 5) : 0; } },
};

export default video({
  hook: 'Build a run from king down to ace',
  caption: 'Play a short one-deck game or the full two decks. Every deal can be won.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Put a seven on an eight' },
    { take: 'b', cap: 'A finished run leaves the table' },
    { take: 'c', cap: 'Clear every column to win' },
  ],
  find: { moments: look(cfg, shots) },
});
