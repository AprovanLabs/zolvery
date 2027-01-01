import { video, type Take, type Cap } from 'kit';
import { homeCount, placeOf, tableOf } from 'repo/games/cards-and-marbles/board';
import { layout } from 'repo/games/cards-and-marbles/layout';
import { choice, NONE } from 'repo/games/cards-and-marbles/pick';

const done = (m: any) => m.b.done[m.seat];
const rank = (m: any) => (m.mv[0] === 'play' ? m.mv[1].card[0] : '');
const from = (m: any) => m.a.at[m.mv[1].path[0]];
const to = (m: any) => m.mv[1].path[1];
const steps = (p: number) => `${71 - p} step${p === 70 ? '' : 's'} from home`;
const live = (ms: any[]) => ms.every((m) => m.mv[0] === 'play' && done(m).kind !== 'fold');
const busy = (s: any) => s.at.filter((p: number) => p >= 0 && p <= 70).length;

async function choose(c: Cap, m: any, seen = true) {
  const { card, swap } = m.mv[1];
  const hand = c.loc(`.c-hand [data-card="${card}"]`).first();
  if (seen) await press(c, hand, 0.5); else { await c.click(hand, { mark: false, dom: true }); await c.rec(0.3); }
  const src = c.loc(`.c-hit[data-kind="source"][aria-label="Your marble ${steps(from(m))}"]`);
  if (await src.count()) await press(c, src, 0.35);
  const goal = to(m) > 70 ? `Move to home spot ${to(m) - 70}` : `Move to ${steps(to(m))}`;
  await tap(c, swap !== undefined ? `.c-hit[aria-label$=", ${steps(to(m))}"]` : `.c-hit[aria-label^="${goal}"]`);
}

const GAME = {
  open: { settings: { marbles: '3' }, w: 460, h: 640, css: '.c-bar,.z-seats{display:none!important}' },
  crop: ['.c-table', '.c-hand'],
  max: 300,
  len: 5.2,
  w: (m: any) => (m.seat ? 0.6 : 2.2),
  act: (c: Cap, m: any) => choose(c, m),
};

type M = { seat: number; mv: any; a: any; b: any; i: number; k: number; last: boolean; r: any };
type G = {
  open?: any; crop?: string[]; pad?: number; max?: number; len?: number; lead?: number; tail?: number;
  choose?: (m: any, seat: number, i: number, s: any) => any;
  /** Shows the viewer's input before the move is sent. */
  act?: (c: Cap, m: M) => any;
  /** Relative time each move gets. */
  w?: (m: M) => number;
};
const G: G = GAME as any;

async function match(s: any, seed: number, o: any = {}) {
  const open = { level: 'easy', ...G.open, ...o, seed };
  return s.play(await s.start(open), undefined, G.max ?? 400, G.choose && ((m: any, seat: number, i: number) => G.choose!(m, seat, i, s)));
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

const board = { open: { css: '.c-bar{display:none!important}.c-hand{visibility:hidden!important}' }, crop: ['.z-seats', '.c-table'], act: (c: Cap, m: M) => choose(c, m, false) };

/** One jack swap on its own: pick the jack, look at the options, swap, and hold. */
const swap = {
  open: { speed: 'relaxed' },
  lead: 0.6,
  len: 4.4,
  async act(c: Cap, m: M) {
    await press(c, c.loc(`.c-hand [data-card="${m.mv[1].card}"]`), 1.4);
    await tap(c, `.c-hit[aria-label$=" ${steps(to(m))}"]`, 0.15);
  },
};

export default video({
  hook: 'Play a jack to swap marbles with a rival',
  caption: 'Four to six players race marbles home with a deck of cards. A four even moves you backward.',
  takes: { a: shot(30, 125, 4), b: shot(114, 106, 1, swap), c: shot(60, -3, 3, board) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Each card moves a marble that far' },
    { take: 'b', from: 0, to: 'end', cap: 'Swap with a rival to jump ahead' },
    { take: 'c', from: 0, to: 'end', cap: 'Get all three marbles home first' },
  ],
  find: {
    best: (s) => search(s, {
      a: [4, (ms) => ms[0].seat === 0 && live(ms) && ms[0].i > 15 && '689T'.includes(rank(ms[0])) && from(ms[0]) > 0 && to(ms[0]) > 0 && to(ms[0]) < 70 && ms[0].a.hands[0].length >= 3 && ms.slice(1).every((m) => !done(m).hit.length) && busy(ms[0].a) + done(ms[0]).hit.length * 4],
      b: [1, (ms) => {
        const m = ms[0];
        if (m.seat || m.mv[0] !== 'play' || done(m).kind !== 'swap' || from(m) < 4 || from(m) > 30 || to(m) > 64 || to(m) - from(m) < 25 || m.a.hands[0].length < 3) return 0;
        const L = layout(m.a, 0), [p, q] = [L.at[placeOf(m.a, 0, from(m))], L.at[placeOf(m.a, 0, to(m))]];
        const c = choice(tableOf(m.a), 0, 'J', { ...NONE, card: m.mv[1].card, from: m.mv[1].path[0] });
        return c.sources.length === 1 && Math.hypot(p.x - q.x, p.y - q.y) * 3 + (to(m) - from(m)) / 3 - c.shown.length * 5;
      }],
      end: [3, (ms) => ms[2].seat === 0 && live(ms) && homeCount(ms[2].b, 0) === 3 && from(ms[2]) > 0 && from(ms[2]) <= 70 && '235689T'.includes(rank(ms[2])) && homeCount(ms[0].a, 1) + homeCount(ms[0].a, 2) + homeCount(ms[0].a, 3) + 1],
    }, 150),
  },
});
