import { video, type Take, type Cap } from 'kit';
import { crossing, held, regionsOf } from 'repo/games/gullmarch/rules';

const L = (m: any) => m.b.last;
const takes = (m: any) => L(m).took > -2;
const chain = (ms: any[]) => ms.every((m, k) => m.seat === 0 && takes(m) && (k === 0 ? m.a.fresh > 0 && m.mv[1].place === m.mv[1].from : m.mv[1].from === ms[k - 1].mv[1].to && !m.a.fresh));
const sea = (m: any) => takes(m) && crossing(m.a.map, m.mv[1].from, m.mv[1].to) === 'sea';
const far = (m: any) => { const [p, q] = [m.mv[1].from, m.mv[1].to].map((i) => m.a.map.territories[i].at); return Math.hypot(p[0] - q[0], p[1] - q[1]); };

const GAME = {
  open: { settings: { land: 'islands' }, w: 640, h: 640, portrait: false, css: '.z-controls{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  w: (m: any) => (m.a.fresh ? 1.6 : 1),
  async act(c: Cap, m: any) {
    const o = m.mv[1];
    if (o.from === undefined) return tap(c, o.place ?? 0);
    if (m.a.fresh > 0 || m.a.last?.path.at(-1) !== o.from) await press(c, o.from, 0.5);
    await tap(c, o.to);
  },
};

type M = { seat: number; mv: any; a: any; b: any; i: number; k: number; last: boolean; r: any };
type G = {
  open?: any; crop?: string[]; pad?: number; max?: number; len?: number; lead?: number; tail?: number;
  /** Shows the viewer's input before the move is sent. */
  act?: (c: Cap, m: M) => any;
  /** Relative time each move gets. */
  w?: (m: M) => number;
};
const G: G = GAME as any;

async function match(s: any, seed: number, o: any = {}) {
  const open = { level: 'easy', ...G.open, ...o, seed };
  return s.play(await s.start(open), undefined, G.max ?? 400);
}
const movesOf = (r: any, i: number, n: number): M[] => r.log.slice(i, i + n).map((l: any, k: number) => ({ seat: l.seat, mv: l.move, a: r.hist[i + k].state, b: r.hist[i + k + 1].state, i: i + k, k, last: i + k === r.log.length - 1, r }));
const at = (t: any) => (typeof t === 'number' ? `[data-cell="${t}"]` : t);
async function tap(c: Cap, t: any, wait = 0) {
  const l = (typeof at(t) === 'string' ? c.loc(at(t)) : t).first();
  if (await l.count()) { const p = await c.mid(l); c.tap(p.x, p.y); }
  if (wait) await c.rec(wait);
}
async function press(c: Cap, t: any, wait = 0) {
  const l = (typeof at(t) === 'string' ? c.loc(at(t)) : t).first();
  if (await l.count()) await c.click(l);
  if (wait) await c.rec(wait);
}
async function pick(c: Cap, from: any, to: any, wait = 0.4) { await press(c, from, wait); await tap(c, to); }

/** Films `n` moves of a seeded match from move `from` (negative counts from the end), paced to fill one part. */
function shot(seed: number, from: number, n: number, o: Partial<G> = {}): Take {
  const g = { ...G, ...o };
  let ms: M[] = [];
  return {
    open: { level: 'easy', speed: 'brisk', w: 460, h: 760, dpr: 2.3, ...G.open, ...o.open, seed },
    async prepare(s) {
      const r = await match(s, seed, o.open);
      const i = from < 0 ? r.log.length + from : from;
      ms = movesOf(r, i, n);
      return { replay: r.log.slice(0, i), hold: true };
    },
    async setup(c) {
      await c.skip(1500, 100);
      if (g.crop) await c.around(g.crop, g.pad ?? 10);
    },
    async play(c) {
      const len = (g.len ?? 4.6) * 30, tail = g.tail ?? (ms.at(-1)?.last ? 1.3 : 0.2);
      const ws = ms.map((m) => g.w?.(m) ?? (m.seat ? 0.85 : 1.15)), sum = ws.reduce((x, y) => x + y, 0);
      await c.rec(g.lead ?? 0.3);
      const body = len - c.n - tail * 30;
      let due = c.n;
      for (const m of ms) {
        due += (body * ws[m.k]) / sum;
        if (m.seat === 0) {
          await g.act?.(c, m);
          c.mark('m' + m.k);
          await c.move(m.mv);
        } else { c.mark('m' + m.k); await c.bot(m.mv); }
        await c.rec(Math.max(0.25, (due - c.n) / 30));
      }
      await c.rec(tail);
    },
  };
}

/** Rates windows of `n` moves over many seeds and prints the best for each part. A part named `end*` rates the finish. */
async function search(s: any, rates: Record<string, [number | number[], (ms: M[], r: any) => any]>, count = 30, o: any = {}) {
  const out: Record<string, any[]> = {};
  for (let seed = 1; seed <= count; seed++) {
    const r = await match(s, seed, o), L = r.log.length;
    for (const [name, [ns, rate]] of Object.entries(rates)) for (const n of [ns].flat()) {
      const starts = name.startsWith('end') ? (r.match.result?.winners?.includes(0) && L >= n ? [L - n] : []) : Array.from({ length: Math.max(0, L - n) }, (_, i) => i);
      for (const i of starts) {
        const ms = movesOf(r, i, n), v = rate(ms, r);
        if (v) (out[name] ??= []).push([+v, seed, name.startsWith('end') ? -n : i, n, ms.map((m) => (m.seat ? 'b' : 'A') + JSON.stringify(m.mv[1] ?? m.mv[0])).join(' ')]);
      }
    }
  }
  for (const name in rates) {
    const seen = new Set();
    console.log('#', name);
    for (const x of (out[name] ?? []).sort((p, q) => q[0] - p[0]).filter((x) => !seen.has(x[1]) && seen.add(x[1])).slice(0, 6)) console.log(x.join(' | ').slice(0, 220));
  }
}

/** The browser can draw a different map from the same seed, so it starts from the simulated one. */
function same(seed: number, from: number, n: number): Take {
  const t = shot(seed, from, n);
  return { ...t, prepare: async (s, o) => ({ ...(await t.prepare!(s, o)), patch: (await match(s, seed)).hist[0].state }) };
}

export default video({
  hook: 'Sail your army across the map to strike',
  caption: 'Conquer a new map every match with two to six players. No dice, so you always know what an attack costs.',
  takes: { a: same(8, 4, 3), b: same(106, 6, 3), c: same(60, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Raise troops and march on your neighbors' },
    { take: 'b', from: 0, to: 'end', cap: 'Sail from one harbor to any other' },
    { take: 'c', from: 0, to: 'end', cap: 'Hold enough land to win on the spot' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => chain(ms) && ms[0].a.round >= 1 && !ms.some(sea) && ms[0].a.fresh + ms.filter((m) => L(m).took === 1).length],
      b: [3, (ms) => chain(ms) && sea(ms[0]) && ms[0].a.fresh + (L(ms[0]).took === 1 ? 5 : 0) + (regionsOf(ms[2].b, 0) > regionsOf(ms[0].a, 0) ? 3 : 0) + far(ms[0]) / 60],
      end: [3, (ms) => chain(ms) && held(ms[2].b, 0) === ms[2].b.goal && ms.filter((m) => L(m).took === 1).length * 3 + held(ms[2].b, 1)],
    }, 200),
  },
});
