import { video, type Take, type Cap } from 'kit';
import { fight, rankOf } from 'repo/games/lattaque/rules';

const F = (m: any): [number, number] | null => (m.mv[0] === 'move' ? m.b.recent.at(-1).fight : null);
const ok = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => m.mv[0] === 'move');
const beats = (m: any) => { const f = F(m); return !!f && f[1] <= 6 && f[0] > 1 && fight(...f) === 1; };
const upset = (m: any) => F(m)?.[0] === 1 && F(m)?.[1] === 6 && !!m.a.shown[m.mv[1].to];

const GAME = {
  open: { css: '.la-hint,.la-foot,.z-reference{display:none!important}' },
  crop: ['.z-seats', '.z-cells'],
  max: 120,
  w: (m: any) => (m.seat ? 0.8 : 1.2) + (F(m) ? 0.8 : 0),
  act: (c: Cap, m: any) => pick(c, m.mv[1].from, m.mv[1].to),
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
/** Picks a piece, shows where it can go, then taps the target. */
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
  hook: 'Your weakest soldier can beat their strongest',
  caption: "Hide your flag and hunt for theirs. Based on the French game L'Attaque by Hermance Edan.",
  takes: { a: shot(103, 28, 3), b: shot(28, 28, 3, { w: (m) => (m.k === 1 ? 1.6 : m.k ? 1.4 : 0.8) }), c: shot(10, -3, 3, { open: { css: '.la-foot,.z-reference{display:none!important}' }, crop: ['.z-seats', '.la-hint'] }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'A higher number wins the attack' },
    { take: 'b', from: 0, to: 'end', cap: 'Your 1 beats their 6 when it attacks' },
    { take: 'c', from: 0, to: 'end', cap: 'Find their flag in the back row' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ok(ms) && ms[0].i >= 6 && !F(ms[0]) && !F(ms[1]) && beats(ms[2]) && !ms[2].a.shown[ms[2].mv[1].to] && F(ms[2])![1] + ms[0].i / 10],
      b: [3, (ms) => ok(ms) && (upset(ms[0]) || upset(ms[2])) && ms.filter(upset).length * 5 + (upset(ms[2]) ? 2 : 0) + (F(ms[1]) ? 0 : 1)],
      end: [3, (ms) => ok(ms) && ms[2].b.over === 'flag' && rankOf(ms[2].a.board[ms[2].mv[1].from]) + (beats(ms[0]) ? 6 : 0) + Math.min(ms[0].i, 30) / 10],
    }, 300),
  },
});
