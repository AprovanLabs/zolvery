import { video, type Take, type Cap } from 'kit';
import * as T from 'repo/games/three-peaks/rules';
// ---- Finds the best moment for each part in seeded matches and films it.

type Ev = { i: number; seat: number; mv: any; a: any; b: any; r: any; end: boolean; won: boolean };
/** `rate` scores the move at `e` and may return [score, first move, moves]. */
type Shot = { rate: (e: Ev) => any; back?: number; n?: number; gap?: number | ((e: Ev, k: number) => number); lead?: number; tail?: number; len?: number; crop?: string[]; open?: any; choose?: any; patch?: any; seeds?: number; from?: number; max?: number; stop?: any; tap?: any; act?: any; after?: any; extra?: number; fit?: any; win?: boolean; pre?: any; post?: any; css?: string; pad?: number; full?: boolean; settle?: number };

const ev = (r: any, i: number): Ev => ({ i, seat: r.log[i].seat, mv: r.log[i].move, a: r.hist[i].state, b: r.hist[i + 1].state, r, end: !!r.hist[i + 1].result, won: !!r.match.result?.winners?.includes(0) });
const seen = new Map<string, Promise<any>>();

async function best(s: any, o: Shot, cfg: any) {
  const { seeds = 20, from = 1, max = 400 } = { ...cfg, ...o };
  const choose = o.choose ?? cfg.choose, stop = o.stop ?? cfg.stop;
  let top: any = null;
  for (let seed = from; seed < from + seeds; seed++) {
    const op = { level: 'easy', ...cfg.open, ...o.open, seed };
    const key = JSON.stringify([op.seed, op.settings, op.level, op.count, max]) + choose + stop + o.patch;
    if (!seen.has(key)) seen.set(key, (async () => {
      const m = await s.start(op);
      if (o.patch) Object.assign(m.state, await o.patch(m.state, seed));
      const r: any = await s.play(m, stop, max, choose && ((m: any, seat: number, i: number) => choose(m.state, seat, i, () => s.bot(m, seat))));
      r.patch = o.patch && (await o.patch((await s.start(op)).state, seed));
      return r;
    })());
    const r = await seen.get(key)!;
    if (o.win && !r.match.result?.winners?.includes(0)) continue;
    for (let i = 0; i < r.log.length; i++) {
      const v = o.rate(ev(r, i));
      const [sc, at = i - (o.back ?? 0), n = o.n ?? (o.back ?? 0) + 1] = Array.isArray(v) ? v : [v];
      if (sc > 0 && at >= 0 && (!top || sc > top.sc)) top = { sc, seed, at, n: Math.min(n, r.log.length - at), r };
    }
  }
  if (!top) throw new Error('no such moment in ' + seeds + ' seeds');
  return top;
}

/** A touch ring on the visible part of an element. */
async function touch(c: Cap, t: any) {
  const l = (typeof t === 'string' ? c.loc(t) : t)?.first();
  if (!l || !(await l.count())) return false;
  const p = await l.evaluate((e: Element) => {
    const b = e.getBoundingClientRect();
    for (const [u, v] of [[0.5, 0.5], [0.3, 0.4], [0.2, 0.3], [0.12, 0.25], [0.5, 0.15], [0.5, 0.08], [0.08, 0.5], [0.7, 0.5]]) {
      const x = b.x + b.width * u, y = b.y + b.height * v;
      if (e.contains(document.elementFromPoint(x, y))) return [x, y];
    }
    return [b.x + b.width / 2, b.y + b.height / 2];
  });
  c.tap(p[0], p[1]);
  return true;
}

/** Really clicks an element, then waits. */
async function press(c: Cap, t: any, wait = 0.35) {
  const l = (typeof t === 'string' ? c.loc(t) : t).first();
  if (!(await l.count())) throw new Error('nothing to press: ' + t);
  await touch(c, l);
  await l.evaluate((e: any) => e.click());
  await c.settle();
  if (wait) await c.rec(wait);
}

function film(cfg: any) {
  return (o: Shot): Take => {
    const C = { lead: 0.4, tail: 0.6, gap: 0.8, len: 4.4, ...cfg, ...o };
    let M: any;
    return {
      open: { level: 'easy', speed: 'fast', w: 460, h: 1000, room: 560, dpr: 2.3, ...cfg.open, ...o.open, css: (cfg.css ?? '') + (o.css ?? '') },
      async prepare(s) {
        M = await best(s, o, cfg);
        console.log(`${s.m.name}: seed ${M.seed}, moves ${M.at}+${M.n}, score ${M.sc}`);
        return { seed: M.seed, replay: M.r.log.slice(0, M.at), hold: true, ...(M.r.patch ? { patch: M.r.patch } : {}) };
      },
      async setup(c) {
        await c.skip(C.settle ?? 1500, 100);
        await C.pre?.(c, M);
        if (C.fit) await C.fit(c, M);
        else if (C.crop) {
          const sels: any[] = [];
          for (const q of C.crop) { const l = c.loc(q); if (await l.count()) sels.push(l.first(), l.last()); }
          await c.around(sels, C.pad ?? 10, C.extra ?? 0, !!C.full);
        }
      },
      async play(c) {
        await c.rec(C.lead);
        for (let k = 0; k < M.n; k++) {
          const e = ev(M.r, M.at + k);
          if (e.seat === 0) {
            const done = await C.act?.(c, e, k);
            if (!done) {
              const t = C.tap ? C.tap(e, c) : typeof e.mv[1] === 'string' ? `.z-hand [data-card="${e.mv[1]}"]` : null;
              if (t) { await touch(c, t); await c.rec(0.1); }
              c.mark('m' + k);
              await c.move(e.mv);
            }
          } else { c.mark('m' + k); await c.bot(e.mv); }
          await C.after?.(c, e, k);
          await c.rec(typeof C.gap === 'number' ? C.gap : C.gap(e, k));
        }
        await C.post?.(c, M);
        await c.rec(Math.max(C.tail, C.len - c.n / 30));
      },
    };
  };
}

const look = (cfg: any, shots: Record<string, Shot>) => async (s: any) => {
  for (const [k, o] of Object.entries(shots)) {
    const M = await best(s, o, cfg).catch((e) => console.log(k, 'NONE', e.message));
    if (M) console.log(k, 'seed', M.seed, 'score', M.sc, M.r.log.slice(M.at, M.at + M.n).map((l: any) => l.seat + ':' + JSON.stringify(l.move)).join(' '));
  }
};


/** Solves a deal with every card known, trying the longest runs first. */
function solve(s: any, greedy = false) {
  const cards = s.cards.slice(), stock = s.stock.slice(), path: number[] = [], dead = new Set<string>();
  let work = 60000;
  const go = (top: number, k: number, left: number): boolean => {
    if (!left) return true;
    if (--work < 0) return false;
    const key = cards.map((c: number) => (c < 0 ? 0 : 1)).join('') + k + ':' + top;
    if (dead.has(key)) return false;
    const opts = T.playable({ cards, waste: [top] }), hint = T.advise({ cards, waste: [top] });
    opts.sort((x, y) => (y === hint ? 1 : 0) - (x === hint ? 1 : 0));
    for (const i of opts) {
      const c = cards[i];
      cards[i] = -1; path.push(i);
      if (go(c, k, left - 1)) return true;
      cards[i] = c; path.pop();
    }
    if (k > 0 && !(greedy && opts.length)) { path.push(-1); if (go(stock[k - 1], k - 1, left)) return true; path.pop(); }
    dead.add(key);
    return false;
  };
  return go(s.waste[0], stock.length, 28) ? path : [];
}
let plan: number[] = [];

const cfg = {
  open: { settings: { level: 'easy' }, w: 480 }, seeds: 80, crop: ['.z-stats', '.z-table'], gap: 0.5,
  choose: (s: any, _: number, i: number) => { if (!i) plan = solve(s); return plan[i] >= 0 ? ['play', plan[i]] : ['draw']; },
  tap: (e: Ev) => (e.mv[0] === 'play' ? `.tp-peaks [data-card="${T.face(e.a.cards[e.mv[1]])}"]` : '.tp-foot .z-pile'),
};
const shot = film(cfg);
const run = (e: Ev) => { let n = 0; while (e.r.log[e.i + n]?.move[0] === 'play') n++; return n; };
const fresh = (e: Ev) => e.i > 0 && e.r.log[e.i - 1].move[0] === 'draw';

const shots: Record<string, Shot> = {
  // A steady run early on.
  a: { n: 7, rate: (e) => (fresh(e) && T.left(e.a) > 18 && run(e) >= 7 && T.rank(T.topOf(e.a)) === 5 ? 10 - run(e) / 10 : 0) },
  // The longest run.
  b: { choose: (s: any, _: number, i: number) => { if (!i) plan = solve(s, true); return plan[i] >= 0 ? ['play', plan[i]] : ['draw']; },
    rate: (e) => {
      if (!fresh(e) || T.left(e.a) > 24 || run(e) < 9) return 0;
      const n = run(e), len = Math.min(n, 12);
      return [n, e.i + n - len, len];
    }, gap: (e, k) => (e.r.log[e.i + 1]?.move[0] === 'play' ? 0.36 : 1) },
  // Clear the last cards.
  c: { back: 5, win: true, gap: 0.5, tail: 1.4, rate: (e) => (e.end && e.r.log.slice(e.i - 5).every((l: any) => l.move[0] === 'play') ? T.scoreOf(e.b) : 0) },
};

export default video({
  hook: 'Chain cards one rank up or down',
  caption: 'Clear all three peaks. Every deal can be won, and there is a new one each day.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'A six takes a five or a seven' },
    { take: 'b', cap: 'Each card in a run scores more' },
    { take: 'c', cap: 'Clear all three peaks to win' },
  ],
  find: { moments: look(cfg, shots) },
});
