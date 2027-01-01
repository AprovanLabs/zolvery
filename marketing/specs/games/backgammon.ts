import { video, type Take, type Cap } from 'kit';
import { BAR, OFF, apply, see } from 'repo/games/backgammon/board';

const cell = (p: number) => (p === BAR ? 6 : p === OFF ? 27 : p <= 6 ? 27 - p : p <= 12 ? 26 - p : p <= 18 ? p - 13 : p - 12);
const hops = (m: any): number[][] => m.b.last.hops;
const dbl = (m: any) => m.a.dice[0] === m.a.dice[1];
const clean = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => !m.a.passed.length && !m.b.passed.length);
/** Points where this move hits. */
function hits(m: any) {
  const pos = see(m.a.sides, m.seat);
  return hops(m).filter(([f, t]) => apply(pos, f, t)).map((h) => h[1]);
}
async function spot(c: Cap, p: number) {
  const i = cell(p), b = await c.box(`[data-cell="${i}"]`);
  return { x: b.x + b.width / 2, y: i < 14 ? b.y + 22 : b.y + b.height - 22 };
}
async function touch(c: Cap, p: number, wait: number) {
  const { x, y } = await spot(c, p);
  c.tap(x, y);
  await c.page.mouse.click(x, y);
  await c.page.mouse.move(1, 1);
  await c.settle();
  await c.rec(wait);
}

const GAME = {
  open: { w: 520, h: 600, speed: 'fast', css: '.z-controls,.z-auto{display:none!important}' },
  crop: ['.z-seats', '.b-board', '.z-dice'],
  len: 5,
  w: (m: any) => (m.seat ? 1 : 1 + hops(m).length * 0.7),
  async act(c: Cap, m: any) {
    const quick = hops(m).length > 2;
    for (const [f, t] of hops(m)) { await touch(c, f, quick ? 0.17 : 0.3); await touch(c, t, quick ? 0.3 : 0.5); }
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

export default video({
  hook: 'Race all 15 checkers home and off the board',
  caption: 'Play a single game, or a match to 3 or 5 points with the doubling cube. Play one game, or a match to five points with the doubling cube.',
  takes: { a: shot(62, 10, 2), b: shot(48, 17, 2), c: shot(9, -3, 3, { len: 5.8 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Each die moves one checker' },
    { take: 'b', from: 0, to: 'end', cap: 'Hit a lone checker to send it to the bar' },
    { take: 'c', from: 0, to: 'end', cap: 'Bear off every checker to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [2, (ms) => clean(ms) && ms[0].i >= 4 && ms[0].i < 16 && !dbl(ms[0]) && hops(ms[0]).length === 2 && hops(ms[0])[0][0] !== hops(ms[0])[1][0] && hops(ms[0])[0][1] !== hops(ms[0])[1][0] && !hits(ms[0]).length && !hits(ms[1]).length && !ms[0].a.sides[0][BAR] && !ms[0].a.sides[1][BAR] && !dbl(ms[1]) && ms[0].a.dice[0] + ms[0].a.dice[1]],
      b: [2, (ms) => !dbl(ms[1]) && ms[0].seat === 0 && ms[0].b.passed.length > 0 && ms[0].i >= 6 && ms[0].i < 30 && !dbl(ms[0]) && hops(ms[0]).length === 2 && hits(ms[0]).length === 1 && hops(ms[0])[0][1] === hits(ms[0])[0] && !ms[0].a.sides[0][BAR] && !ms[0].a.sides[1][BAR] && 20 - Math.abs(hits(ms[0])[0] - 12) + hops(ms[0])[0][2]],
      end: [3, (ms) => clean(ms) && ms[2].seat === 0 && dbl(ms[0]) && ms[0].b.sides[0][OFF] - ms[0].a.sides[0][OFF] === 4 && hops(ms[2]).length <= 2 && ms[0].a.sides[1][OFF] + hops(ms[2]).length * 3],
    }, 150),
  },
});
