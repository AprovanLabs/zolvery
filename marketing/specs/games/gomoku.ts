import { video, type Take, type Cap } from 'kit';

const N = 13, D = [[0, 1], [1, 0], [1, 1], [1, -1]];
const get = (b: number[], r: number, c: number) => (r < 0 || c < 0 || r >= N || c >= N ? -1 : b[r * N + c]);
/** Longest run through `i` for color `k`, and how many of its ends are open. */
function runs(b: number[], i: number, k: number) {
  const r = (i / N) | 0, c = i % N;
  return D.map(([dr, dc]) => {
    let n = 1, open = 0;
    for (const s of [1, -1]) {
      let j = 1;
      while (get(b, r + dr * s * j, c + dc * s * j) === k) { n++; j++; }
      if (get(b, r + dr * s * j, c + dc * s * j) === 0) open++;
    }
    return { n, open };
  });
}
const col = (m: any) => m.b.board[m.mv[1]];
const four = (m: any) => runs(m.b.board, m.mv[1], col(m)).some((x) => x.n === 4 && x.open > 0);
const forced = (m: any) => runs(m.a.board, m.mv[1], 3 - col(m)).some((x) => x.n >= 5);
const threes = (m: any) => runs(m.b.board, m.mv[1], col(m)).filter((x) => x.n === 3 && x.open === 2).length;

const GAME = {
  open: { level: 'medium', css: '.g-foot{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  max: 80,
  act: (c: Cap, m: any) => tap(c, m.mv[1]),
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
  hook: 'Force every reply on the way to five in a row',
  caption: 'Gomoku. Place stones where the lines cross and be first to make an unbroken line of five.',
  takes: { a: shot(250, -11, 4), b: shot(250, -7, 4), c: shot(250, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Build lines of three open at both ends' },
    { take: 'b', from: 0, to: 'end', cut: false, cap: 'Make four and force them to block' },
    { take: 'c', from: 0, to: 'end', cut: false, cap: 'Five in a row wins the game' },
  ],
  find: {
    best: (s) => search(s, {
      end: [11, (ms) => {
        if (ms[0].seat !== 0 || ms[0].i < 4 || ms[0].a.black !== 0 || ms.some((m) => m.mv[0] !== 'place')) return 0;
        if (![4, 6].every((k) => four(ms[k]) && forced(ms[k + 1]))) return 0;
        if (forced(ms[0]) || forced(ms[2])) return 0;
        return 1 + threes(ms[0]) + threes(ms[2]) + (forced(ms[9]) ? 2 : 0) + Math.min(ms[0].i, 20) / 10;
      }],
    }, 400),
  },
});
