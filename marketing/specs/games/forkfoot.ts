import { video, type Take, type Cap } from 'kit';
import { INN, choices, readValley, remaining } from 'repo/games/forkfoot/valley';

const V = (m: any) => readValley(m.a.forks);
const opts = (m: any) => choices(V(m), m.a.sides, m.seat, m.a.dice[0]);
const ch = (m: any) => opts(m).find((o) => o.from === m.mv[1].from && o.to === m.mv[1].to)!;
const hit = (m: any) => m.b.last.hit >= 0;
const inn = (m: any) => V(m).kind[m.mv[1].to] === INN;
const ok = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => !m.b.passed.length);

const GAME = {
  open: { w: 460, h: 760, css: '.z-dice-foot,.z-status{display:none!important}' },
  crop: ['.ff-board', '.z-dice-row'],
  lead: 0.5,
  w: (m: any) => (m.seat ? 0.9 : 1.3),
  act: (c: Cap, m: any) => tap(c, m.mv[1].to),
};

type M = { seat: number; mv: any; a: any; b: any; i: number; k: number; last: boolean; r: any };
type G = {
  open?: any; crop?: string[]; pad?: number; max?: number; len?: number; lead?: number; tail?: number;
  /** Shows the viewer's input before the move is sent. */
  act?: (c: Cap, m: M) => any;
  /** Relative time each move gets. */
  w?: (m: M) => number;
  setup?: (c: Cap, ms: M[]) => any;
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
      await g.setup?.(c, ms);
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

/** Crops to the stretch of the valley these moves cross. */
const near = {
  lead: 0.4,
  async setup(c: Cap, ms: M[]) {
    const b = await c.box('.ff-board');
    const ys = await Promise.all(ms.flatMap((m) => [m.mv[1].from, m.mv[1].to]).map(async (i) => (await c.mid(at(i))).y));
    const h = Math.min(b.height, Math.max(b.width * 0.95, Math.max(...ys) - Math.min(...ys) + 130));
    const y = Math.max(b.y, Math.min(b.y + b.height - h, (Math.max(...ys) + Math.min(...ys)) / 2 - h / 2));
    c.setClip({ x: b.x, y, width: b.width, height: h });
  },
};

export default video({
  hook: 'Take the muddy shortcut or stop at an inn',
  caption: 'Race two travelers to the top with up to four players. Inns on the long road earn an extra roll.',
  takes: { a: shot(145, 6, 3), b: shot(85, 12, 3, near), c: shot(199, -3, 3, { ...near, len: 5 }) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Roll and pick a road at each fork' },
    { take: 'b', from: 0, to: 'end', cap: 'Rest at an inn, then knock a rival back' },
    { take: 'c', from: 0, to: 'end', cap: 'Get both travelers to the flag first' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ok(ms) && ms[0].i >= 3 && ms[0].mv[1].from > 0 && new Set(opts(ms[0]).filter((o) => o.from === ms[0].mv[1].from).map((o) => o.way)).size === 2 && !ms.some(hit) && ms[2].seat === 1 && ms.reduce((n, m) => n + ch(m).path.length, 0)],
      b: [3, (ms) => ok(ms) && hit(ms[1]) && ms[1].seat === 0 && inn(ms[0]) && ms[2].seat === 1 && V(ms[1]).cost[0] - V(ms[1]).cost[ms[1].mv[1].to] + 1],
      end: [3, (ms) => ok(ms) && ms[2].seat === 0 && ms[2].b.sides[0].every((p: number) => p === V(ms[2]).end) && 20 - remaining(V(ms[2]), ms[2].b.sides[1]) + (inn(ms[1]) ? 3 : 0)],
    }, 200),
  },
});
