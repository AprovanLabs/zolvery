import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, span } from './shared/cards';

const peg = (e: Ev) => e.b.pegs.at(-1);
const has = (e: Ev, k: string) => e.mv[0] === 'play' && peg(e).combos.some((c: any) => c.kind === k);
const pts = (e: Ev) => peg(e).combos.reduce((n: number, c: any) => n + c.points, 0);
const cfg = {
  seeds: 30, crop: ['.z-seats', '.cr-board', '.z-table', '.z-hand'], css: '.z-status,.z-board > .z-button,.z-reference{display:none!important}',
  gap: (e: Ev) => (pts(e) ? 1.2 : 0.7),
};
const shot = film(cfg);
const live = (w: Ev[]) => w.length && w.every((e) => e.mv[0] === 'play' && e.b.phase === 'play' && !e.end);

const shots: Record<string, Shot> = {
  // Make fifteen, then pair.
  a: { n: 3, rate: (e) => { const w = span(e, 3); return e.seat && live(w) && has(w[1], 'fifteen') && w[2].seat === 1 ? 1 + (peg(e).count === 10 ? 2 : 0) - (peg(w[2]).closed ? 0.5 : 0) : 0; } },
  // Count a big hand.
  b: { open: { w: 380, dpr: 2.8 }, tail: 0.6, len: 4.2,
    css: '.cr-row:nth-child(n+3){display:none!important}', crop: ['.cr-board', '.z-table'],
    rate: (e) => { if (e.b.phase !== 'show' || e.a.phase !== 'play' || e.end) return 0; const h = e.b.shown[0]; if (h.seat) return 0; return h.combos.length >= 4 && h.combos.some((c: any) => c.kind === 'run') ? [h.points, e.i + 1, 0] : 0; },
    post: async (c: Cap, M: any) => {
      const row = M.r.hist[M.at].state.shown.findIndex((h: any) => !h.seat && !h.crib);
      for (let i = 0; i < 4; i++) await press(c, c.loc('.cr-row').nth(row).locator('.cr-combo').nth(i), 0.8);
    } },
  // Peg out.
  c: { back: 2, win: true, tail: 1.5, rate: (e) => (e.end && e.b.phase === 'play' && !e.seat && live(span(e, 2, -2)) ? 1 + pts(e) : 0) },
};

export default video({
  hook: 'Race your peg to 61 points',
  caption: 'Cribbage with a pegboard. Score for fifteens, pairs and runs, and take turns owning the crib.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Bring the count to 15 for two points' },
    { take: 'b', cap: 'Count every combo in your hand' },
    { take: 'c', cap: 'You win the moment you reach 61' },
  ],
  find: { moments: look(cfg, shots) },
});
