import { video, type Take, type Cap } from 'kit';
import { leader, order, placeOf } from 'repo/games/cairn-call/rules';

const slides = (ms: any[]) => ms.every((m) => m.mv[0] === 'slide');
const won = (r: any) => r.match.result?.winners?.[0] === 0 && placeOf(r.match.state, r.match.state.calls[0].stone) === 0;

const course = { crop: ['.z-seats', '.cc-course'], act: (c: Cap, m: any) => tap(c, `[data-piece="stone${m.b.last.stone}"]`) };

const GAME = {
  open: { settings: { rounds: '1' }, speed: 'fast', w: 480, h: 700, css: '.z-bar,.cc-status,.cc-next{display:none!important}' },
  crop: ['.z-seats', '.cc-course', '.cc-desk'],
  async act(c: Cap, m: any) {
    if (m.mv[0] === 'call') { await press(c, c.loc('.cc-call').nth(m.mv[1]), 0.45); return tap(c, c.loc('.cc-call').nth(m.mv[1])); }
    const p = await c.mid(c.loc('.cc-move').nth(m.a.offer[m.mv[1]][0]));
    await c.page.mouse.move(p.x - 2, p.y); await c.page.mouse.move(p.x, p.y); await c.settle();
    await c.rec(0.45);
    c.tap(p.x, p.y);
    await c.page.mouse.move(1, 1);
  },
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

export default video({
  hook: 'Pick the winning stone, then push it ahead',
  caption: 'Nobody owns a stone in this race. Call the winner early for more points, with up to four players.',
  takes: { a: shot(66, 4, 3, { open: { w: 360, h: 640, css: '.z-bar,.cc-status,.cc-next,.cc-lower{display:none!important}' }, setup: async (c) => { const b = await c.bounds(['.cc-course', '.cc-desk'], 10); const cut = Math.round(b.height * 0.36); c.setClip({ ...b, y: b.y + cut, height: b.height - cut }); }, act: (c, m) => m.mv[0] === 'call' ? GAME.act(c, m) : course.act(c, m) }), b: shot(84, 12, 3, course), c: shot(90, -3, 3, course) },
  parts: [
    { take: 'a', from: 0, to: 'end', cap: 'Call a winner early for more points' },
    { take: 'b', from: 0, to: 'end', cap: 'Move a stone to carry those on top' },
    { take: 'c', from: 0, to: 'end', cap: 'Get your pick to the flag first' },
  ],
  find: {
    best: (s) => search(s, {
      a: [3, (ms, r) => won(r) && ms[0].seat === 0 && ms[0].mv[0] === 'call' && ms[0].a.moves >= 3 && leader(ms[2].b) <= 5 && ms[0].b.last.worth >= 8 && ms[1].mv[0] === 'slide' && ms[0].a.moves + (ms[1].b.last.stone === ms[0].mv[1] ? 5 : 0)],
      b: [3, (ms, r) => won(r) && ms[0].seat === 0 && slides(ms) && ms[0].a.calls[0] && ms[0].b.last.load.includes(ms[0].a.calls[0].stone) && ms[0].b.last.load.length * 5 + (ms[0].b.last.to - ms[0].b.last.from) + leader(ms[0].a) / 3],
      end: [3, (ms, r) => won(r) && ms[0].seat === 0 && ms[2].seat === 0 && slides(ms) && order(ms[0].a).slice(0, 3).reduce((n, k) => n + ms[0].a.at[k], 0) + (placeOf(ms[0].a, ms[0].a.calls[0].stone) > 0 ? 6 : 0)],
    }, 150),
  },
});
