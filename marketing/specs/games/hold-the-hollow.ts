import { video, type Take, type Cap } from 'kit';

const open = { count: 1, settings: { level: 'easy', tips: false }, w: 460, h: 760, css: '.hh-hint,.hh-controls,.z-reference{display:none!important}' };
const melted = (m: any) => m.b.melted - m.a.melted;
const shields = (m: any) => m.b.shield.reduce((x: number, y: number) => x + y, 0) - m.a.shield.reduce((x: number, y: number) => x + y, 0);
const is = (m: any, k: string) => m.mv[0] === k;

async function act(c: Cap, m: any, hand = true) {
  if (is(m, 'walk')) return tap(c, m.mv[1]);
  if (!is(m, 'play')) return;
  const card = c.loc(`[data-card="${m.mv[1].card}"]`).first();
  if (await card.count()) { await c.click(card, { mark: hand, dom: !hand }); await c.rec(0.35); }
  if (m.mv[1].at !== undefined) await tap(c, m.mv[1].at);
}

const GAME = {
  open,
  crop: ['.z-stats', '.hh-map', '.hh-hand'],
  len: 5,
  w: (m: any) => (is(m, 'play') ? 1.5 : is(m, 'end') ? 1.3 : 0.8),
  act: (c: Cap, m: any) => act(c, m),
  // Plays each step of the bot's joined moves on its own.
  async script(s: any, seed: number) {
    let match = await s.start({ ...open, seed });
    const log: any[] = [], hist = [match];
    const go = async (mv: any) => { match = await s.move(match, mv, 0); log.push({ seat: 0, move: mv }); hist.push(match); };
    await go(['pick', 'flint']);
    while (!match.result && log.length < 120) {
      const mv = await s.bot(match, 0);
      if (mv[0] !== 'combo') { await go(mv); continue; }
      for (const k of ['learn', 'walk', 'play']) if (mv[1][k] !== undefined && !match.result) await go([k, mv[1][k]]);
      if (mv[1].end && !match.result) await go(['end']);
    }
    return { match, log, hist };
  },
};

type M = { seat: number; mv: any; a: any; b: any; i: number; k: number; last: boolean; r: any };
type G = {
  open?: any; crop?: string[]; pad?: number; max?: number; len?: number; lead?: number; tail?: number;
  /** Shows the viewer's input before the move is sent. */
  act?: (c: Cap, m: M) => any;
  /** Relative time each move gets. */
  w?: (m: M) => number;
  script?: (s: any, seed: number) => Promise<any>;
};
const G: G = GAME as any;

async function match(s: any, seed: number, o: any = {}) {
  if (G.script) return G.script(s, seed);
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

const map = { crop: ['.z-stats', '.hh-map'], act: (c: Cap, m: M) => act(c, m, false) };

export default video({
  hook: 'Melt the frost before it reaches the cottages',
  caption: 'Hold off the frost alone or with up to two friends. Each keeper brings their own cards.',
  takes: { a: shot(81, 13, 3), b: shot(24, 12, 3, map), c: shot(111, -3, 3, map) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Spend embers on cards that melt frost' },
    { take: 'b', from: 0, to: 'end', cap: 'Shields stop the frost as it creeps in' },
    { take: 'c', from: 0, to: 'end', cap: 'Melt enough frost to bring the dawn' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms) => ms[0].a.turns >= 1 && ms[0].a.turns <= 3 && is(ms[0], 'walk') && ms.slice(1).every((m) => is(m, 'play') && m.mv[1].at !== undefined && melted(m) > 0) && melted(ms[1]) + melted(ms[2])],
      b: [3, (ms) => is(ms[0], 'play') && ms[0].mv[1].at !== undefined && shields(ms[0]) > 0 && is(ms[2], 'end') && !is(ms[1], 'end') && ms[2].b.night?.blocked >= 3 && !ms[2].b.night.lost && ms[2].b.night.blocked],
      end: [3, (ms) => is(ms[2], 'play') && ms.every((m) => is(m, 'play') || is(m, 'walk')) && ms.reduce((n, m) => n + melted(m), 0) + melted(ms[2]) + (7 - ms[2].b.warmth)],
    }, 150),
  },
});
