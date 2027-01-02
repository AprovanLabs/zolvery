// Gameplay of the games in runs/, which the toolkit compiles before recording.
import { open, sim, makes, type Cap, type Capture } from 'kit';

const YARD = 'ai-yard-scramble', BEES = 'ai-honeyline', HEDGE = 'ai-hedge-hoppers', CUP = 'ai-brimful';
const size = { w: 500, h: 800, room: 700, dpr: 2.2, speed: 'normal' };
const cell = (i: number) => `[data-cell="${i}"]`;

/** The first seed whose match has a stretch of `n` moves, starting on Maya's turn, that rates best. */
async function best(slug: string, o: any, n: number, rate: (r: any, i: number) => number, seeds = 40) {
  const s = sim(slug);
  let top: any = null;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = await s.play(await s.start({ ...o, seed }), undefined, 60);
    for (let i = 0; i + n < r.log.length; i++) {
      if (r.log[i].seat !== 0) continue;
      const v = rate(r, i);
      if (v > (top?.v ?? -Infinity)) top = { v, seed, i, r };
    }
  }
  return { ...top, open: { ...size, ...o, seed: top.seed, replay: top.r.log.slice(0, top.i) } };
}

const news = (r: any, i: number, n: number, what: string) => r.hist.slice(i + 1, i + n + 1).filter((m: any) => m.state.news === what).length;
const lively = (n: number) => (r: any, i: number) => {
  const s = r.hist[i].state;
  if (i < 4 || s.score[0] + s.score[1] < 2) return -1;
  return news(r, i, n, 'treat') * 2 + news(r, i, 1, 'treat') + news(r, i, n, 'chase') * 3 - Math.abs(s.score[0] - s.score[1]);
};

/** Crops from the top of `a` to the bottom of `b`, as wide as the game, with room around it. */
async function frame(c: Cap, a: string, b: string, pad = 16) {
  const r = await c.bounds([a, b, '.z-board > :first-child', '.z-board > :last-child'], 0), A = await c.box(a), B = await c.box(b);
  const x = Math.max(0, r.x - pad), y = Math.max(0, A.y - pad);
  c.setClip({ x, y, width: Math.min(c.w - x, r.width + 2 * pad), height: Math.min(c.h - y, B.y + B.height + pad + 4 - y) });
}

async function begin(slug: string, o: any, last = '.z-cells') {
  const c = await open(slug, o);
  await c.freeze(); await c.skip(1500, 100);
  await frame(c, '.z-board > :first-child', last);
  if (await c.loc('.z-cells').count()) await c.region('grid', '.z-cells');
  return c;
}
const tapAt = async (c: Cap, sel: string) => { const p = await c.mid(sel); c.tap(p.x, p.y); };

/** Plays `n` moves of a pre-played match. `mine` shows the taps of a move made on this screen. */
async function play(c: Cap, log: any[], n: number, gap: number, mine: (mv: any) => Promise<void>, shared = false) {
  for (let k = 0; k < n; k++) {
    const { seat, move } = log[k];
    if (seat === 0 || shared) { await mine(move); c.mark('m' + k); await c.move(move); }
    else { await c.bot(move); c.mark('m' + k); }
    await c.rec(gap);
  }
}

// ---- Honeyline: the fewest flights home, found by breadth-first search.
const DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1]];
function flight(s: any, from: number, d: number) {
  const path: number[] = [];
  let r = Math.floor(from / 7), c = from % 7;
  for (;;) {
    r += DIRS[d][0]; c += DIRS[d][1];
    const i = r * 7 + c;
    if (r < 0 || c < 0 || r > 6 || c > 6 || s.hedges.includes(i)) return path;
    path.push(i);
    if (i === s.hive) return path;
  }
}
export function route(s: any): { d: number; to: number; got: number }[] {
  const all = (1 << s.flowers.length) - 1;
  const queue: any[] = [{ at: s.hive, got: 0, way: [] }], seen = new Set([`${s.hive}:0`]);
  for (let q = 0; q < queue.length; q++) {
    const { at, got, way } = queue[q];
    for (let d = 0; d < 4; d++) {
      const path = flight(s, at, d);
      if (!path.length) continue;
      const to = path.at(-1)!;
      let mask = got;
      for (const i of path) { const f = s.flowers.indexOf(i); if (f >= 0) mask |= 1 << f; }
      const next = [...way, { d, to, got: mask === got ? 0 : 1 }];
      if (mask === all && to === s.hive) return next;
      if (!seen.has(`${to}:${mask}`)) { seen.add(`${to}:${mask}`); queue.push({ at: to, got: mask, way: next }); }
    }
  }
  return [];
}
/** A garden whose opening flights gather pollen. */
async function garden(from = 1) {
  const s = sim(BEES);
  for (let seed = from; ; seed++) {
    const o = { seed, daily: true };
    const way = route((await s.start(o)).state);
    if (way.length >= 9 && way.slice(0, 5).filter((w) => w.got).length >= 4) return { o, way };
  }
}

export const takes: Record<string, Capture> = {
  async 'mk-yard'() {
    const n = 6, f = await best(YARD, { level: 'medium' }, n, lively(n));
    const c = await begin(YARD, { ...f.open, hold: true });
    await c.still('mk-yard');
    await c.start('mk-yard');
    await c.rec(0.3);
    await play(c, f.r.log.slice(f.i), n, 0.6, async ([, m]) => { await c.click(cell(m.from)); await c.rec(0.35); await tapAt(c, cell(m.to)); });
    await c.rec(0.5);
    await c.stop(); await c.close();
  },

  async 'mk-bees'() {
    const { o, way } = await garden();
    const c = await begin(BEES, { ...size, ...o });
    await c.start('mk-bees');
    await c.rec(0.3);
    for (const [k, w] of way.slice(0, 6).entries()) {
      c.mark('m' + k);
      await c.click(cell(w.to));
      await c.rec(0.65);
      if (k === 2) await c.still('mk-bees');
    }
    await c.rec(0.4);
    await c.stop(); await c.close();
  },

  // Two people on one screen.
  async 'mk-pass'() {
    const n = 5;
    const f = await best(HEDGE, { shared: true }, n, (r, i) => {
      if (i < 6) return -1;
      const kinds = r.log.slice(i, i + n).map((l: any) => l.move[0]);
      const fences = kinds.filter((k: string) => k === 'fence').length;
      return (kinds[0] === 'fence' ? 2 : 0) - Math.abs(fences - 2) * 2 + Math.min(i, 14) / 10;
    }, 20);
    const c = await begin(HEDGE, { ...f.open, names: ['Priya', 'Sam'] }, '.garden .z-edges');
    await c.region('grid', '.garden .z-edges');
    await c.still('mk-pass');
    await c.start('mk-pass');
    await c.rec(0.3);
    await play(c, f.r.log.slice(f.i), n, 0.7, async ([kind, at]) => { await tapAt(c, kind === 'hop' ? `[data-place="${at}"]` : `[data-line="${at}"]`); await c.rec(0.1); }, true);
    await c.rec(0.5);
    await c.stop(); await c.close();
  },

  async 'mk-cup'() {
    const n = 5;
    const f = await best(CUP, { level: 'medium' }, n, (r, i) => {
      const h = r.hist.slice(i, i + n + 1).map((m: any) => m.state);
      if (i < 2 || h[0].total < 4 || h[0].total > 12) return -1;
      const spill = h.findIndex((s: any, k: number) => k && s.last.spilled);
      if (spill < 0 || h[spill].last.seat !== 1 || h[0].lives[0] < 3) return -1;
      return spill;
    });
    const c = await begin(CUP, { ...f.open, h: 820, room: 760, hold: true }, '.z-hand');
    await c.still('mk-cup');
    await c.start('mk-cup');
    await c.rec(0.3);
    await play(c, f.r.log.slice(f.i), n, 0.75, async ([, card]) => { await tapAt(c, `.z-hand [data-card="${card}"]`); await c.rec(0.15); });
    await c.rec(0.8);
    await c.stop(); await c.close();
  },

  // Boards alone, for grids and cards.
  'mk-boards': makes(['mk-b-yard', 'mk-b-bees', 'mk-b-bees2', 'mk-b-pass', 'mk-b-cup'], async () => {
    const shot = async (slug: string, name: string, o: any, a: string, b = a) => {
      const c = await open(slug, { ...size, ...o });
      await c.freeze(); await c.skip(1500, 100);
      await frame(c, a, b, 12);
      await c.still(name); await c.close();
    };
    const y = await best(YARD, { level: 'medium' }, 4, lively(4));
    await shot(YARD, 'mk-b-yard', { ...y.open, replay: y.r.log.slice(0, y.i + 1) }, '.z-cells');
    const g = await garden();
    const flown = (w: any[], k: number) => w.slice(0, k).map((x) => ({ seat: 0, move: ['fly', x.d] }));
    await shot(BEES, 'mk-b-bees', { ...g.o, replay: flown(g.way, 3) }, '.z-cells');
    const g2 = await garden(g.o.seed + 1);
    await shot(BEES, 'mk-b-bees2', { ...g2.o, day: '2027-01-02', replay: flown(g2.way, 2) }, '.z-cells');
    const h = await best(HEDGE, { shared: true }, 2, (r, i) => (i > 24 ? -1 : r.hist[i].state.fences.filter(Boolean).length), 8);
    await shot(HEDGE, 'mk-b-pass', h.open, '.garden .z-edges');
    const k = await best(CUP, { level: 'medium' }, 2, (r, i) => (i > 2 && r.hist[i].state.total > 8 && r.hist[i].state.total < 16 ? 1 : -1), 5);
    await shot(CUP, 'mk-b-cup', { ...k.open, h: 820, room: 760 }, '.z-board > :nth-child(2)', '.z-hand');
  }),
};
