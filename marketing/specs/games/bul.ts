import { video, type Take, type Cap } from 'kit';
import { countLots } from 'zolvery';
import { choices, landing } from 'repo/games/bul/road';

const cell = (k: number) => { const row = Math.floor(k / 4), col = row % 2 ? 3 - (k % 4) : k % 4; return (2 - row) * 4 + col; };
const L = (m: any) => m.b.last;
const hit = (m: any) => L(m).to < 11 && L(m).foes > 0;
const off = (m: any) => L(m).to === 11 && L(m).foes > 0;
const on = (s: any) => s.road.filter(Boolean).length;
const clean = (ms: any[]) => ms[0].seat === 0 && ms.every((m) => !m.b.passed.length);

const GAME = {
  open: { w: 460, h: 640, css: '.z-dice-foot,.z-status{display:none!important}.z-board{gap:16px!important}' },
  crop: ['.z-seats', '.bul-road', '.z-dice-row'],
  act(c: Cap, m: any) {
    const by = countLots(m.a.dice), open = choices(m.a, 0, by), { from, to } = L(m);
    const clear = !open.includes(to) && open.filter((f) => landing(m.a, 0, f, by) === to).length === 1;
    return tap(c, cell(clear ? to : from));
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
  hook: 'A Maya race played with corn kernels',
  caption: 'Bul is a traditional game of Maya peoples in Belize and Guatemala.',
  takes: { a: shot(14, 12, 4), b: shot(45, 22, 4), c: shot(37, -3, 3) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Carry off every rival you land on' },
    { take: 'b', from: 0, to: 'end', cap: 'Catch its captor to rescue your piece' },
    { take: 'c', from: 0, to: 'end', cap: 'Capture all five to win' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => clean(ms) && hit(ms[0]) && !L(ms[0]).friends && !hit(ms[1]) && !hit(ms[3]) && on(ms[0].a) >= 3 && on(ms[0].a) + (off(ms[2]) ? 6 : 0) + (L(ms[0]).to - L(ms[0]).from) / 2],
      b: [4, (ms) => clean(ms) && hit(ms[0]) && L(ms[0]).friends >= 1 && !hit(ms[1]) && !hit(ms[3]) && L(ms[0]).friends * 5 + on(ms[0].a) + (hit(ms[2]) || off(ms[2]) ? 3 : 0)],
      end: [3, (ms) => clean(ms) && ms[2].seat === 0 && hit(ms[2]) && (hit(ms[0]) ? 5 : off(ms[0]) ? 4 : 0) + L(ms[2]).foes + on(ms[0].a)],
    }, 60),
  },
});
