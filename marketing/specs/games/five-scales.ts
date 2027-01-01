import { video, type Take, type Cap } from 'kit';
import { scores } from 'repo/games/five-scales/rules';

const wt = (m: any) => m.b.last.weight;
const won = (m: any) => scores(m.b)[m.seat] - scores(m.a)[m.seat];

const GAME = {
  open: { w: 560, h: 700, css: '.f-hint{display:none!important}' },
  crop: ['.z-seats', '.f-board'],
  act: (c: Cap, m: any) => tap(c, c.loc('.f-row').nth(m.mv[1]).locator('.f-next')),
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

export default video({
  hook: 'Let them take a light weight, then grab the 9',
  caption: 'The heavier side of each scale wins its prize. Every weight you take uncovers the next one in line.',
  takes: { a: shot(57, 4, 4), b: shot(48, 9, 3, { w: (m) => (m.k === 1 ? 1.8 : 1) }), c: shot(62, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Take the first weight in any line' },
    { take: 'b', from: 0, to: 'end', cap: 'Their pick uncovers a heavier one' },
    { take: 'c', from: 0, to: 'end', cap: 'Tip the last scale to take the lead' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 0 && ms[0].i >= 2 && ms[0].i <= 6 && wt(ms[0]) >= 6 && wt(ms[2]) >= 6 && new Set(ms.map((m) => m.mv[1])).size * 3 + wt(ms[0]) + wt(ms[2])],
      b: [3, (ms) => ms[0].seat === 1 && ms[0].i >= 3 && ms[0].mv[1] === ms[1].mv[1] && wt(ms[0]) <= 4 && wt(ms[1]) === 9 && won(ms[1]) * 3 + (wt(ms[1]) - wt(ms[0])) + ms[1].mv[1]],
      end: [3, (ms) => ms[2].seat === 0 && won(ms[2]) >= 3 && won(ms[2]) * 2 + scores(ms[2].b)[1] + (scores(ms[2].a)[0] <= scores(ms[2].a)[1] ? 6 : 0)],
    }, 150),
  },
});
