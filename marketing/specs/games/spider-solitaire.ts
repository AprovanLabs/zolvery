import { video, type Take, type Cap } from 'kit';
import * as S from 'repo/games/spider-solitaire/rules';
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

/** Drags a card onto a target, and makes the move itself if the drop missed. */
async function carry(c: Cap, from: any, to: any, e: Ev, k: number, sec = 0.6, same: (s: any) => any = (s) => s) {
  const { drag } = await import('kit');
  const was = await c.ev(() => (window as any).cap.moved);
  const a = await c.box(from), b = await c.box(to);
  const p = { x: a.x + a.width / 2, y: a.y + Math.min(a.height / 2, 14) };
  await drag(c, [p, { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 30) }], sec);
  c.mark('m' + k);
  await c.skip(60, 30);
  if ((await c.ev(() => (window as any).cap.moved)) === was) await c.move(e.mv);
  else if (JSON.stringify(same(await c.state())) !== JSON.stringify(same(e.b))) throw new Error('the drop made another move');
  return true;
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


/** The `n` moves from `e`, or none when fewer remain. */
const span = (e: Ev, n: number, from = 0): Ev[] => (e.i + from < 0 || e.i + from + n > e.r.log.length ? [] : Array.from({ length: n }, (_, k) => ev(e.r, e.i + from + k)));
const val = (c: string) => '23456789TJQKA'.indexOf(c[0]) + 2;
/** Scores each finished trick and films it after a rival's lead. `more` adds moves before and after. */
const tricks = (get: (e: Ev) => any, f: (t: any[], w: number, mine: string, e: Ev, x: any) => number, pre = 0, post = 0) => (e: Ev) => {
  const x = get(e);
  if (!x) return 0;
  const t = x.plays ?? x.trick, sc = f(t, x.winner, t.find((p: any) => p.seat === 0)?.card, e, x);
  const skip = pre ? 0 : t[0].seat ? 1 : 0;
  return sc > 0 ? [sc, e.i - t.length + 1 + skip - pre, t.length - skip + pre + post] : 0;
};

const card = (c: Cap, p: number, n = 1) => c.loc(`[data-pile="${p}"] .z-card`).nth(-n);
const win = (e: Ev, n: number) => e.r.log.slice(e.i, e.i + n).map((_: any, k: number) => ev(e.r, e.i + k));
const cleared = (e: Ev) => e.b.home.length > e.a.home.length;
const flipped = (e: Ev) => e.mv[0] === 'play' && e.b.down[e.mv[1][0]] < e.a.down[e.mv[1][0]];
const tall = (s: any, i: number) => {
  const d = s.down[i], u = Math.max(0, S.runOf(s.cols[i], d) - 1), m = Math.max(0, s.cols[i].length - d - 1 - u);
  const left = 3.8 - d * 0.14, cl = (x: number, a: number) => Math.min(0.48, Math.max(a, x));
  const su = cl(left / Math.max(1, m + u), 0.38), sm = cl((left - u * su) / Math.max(1, m), 0.3);
  return d * 0.14 + m * sm + u * su;
};
const cols = (w: Ev[]) => w.flatMap((e) => e.mv[1].slice(0, 2));
const wide = (w: Ev[]) => Math.max(...cols(w)) - Math.min(...cols(w));

/** Crops to the columns in play, or to the whole table. */
const fit = (near: boolean, home = false) => async (c: Cap, M: any) => {
  const B = await c.box('.sp-table'), k = await c.box('.sp-col .z-card'), first = await c.box('[data-pile="0"]'), last = await c.box('[data-pile="9"]');
  const w = win(ev(M.r, M.at), M.n), step = (last.x - first.x) / 9;
  let lo = 0, hi = 9;
  if (near) { lo = Math.min(...cols(w)); hi = Math.max(...cols(w)); if (home) hi = 9; while (hi - lo < 5) { if (lo > 0 && (hi === 9 || lo % 2)) lo--; else hi++; } }
  let most = 1;
  for (const h of M.r.hist.slice(M.at, M.at + M.n + 1)) for (let i = lo; i <= hi; i++) most = Math.max(most, tall(h.state, i));
  const y = near && !home ? first.y - 10 : B.y, x = near ? first.x + lo * step - 6 : B.x;
  const width = home ? B.x + B.width - x : near ? (hi - lo) * step + first.width + 12 : B.width;
  c.setClip({ x, y, width, height: first.y - y + k.height + most * k.width + 14 });
};

const cfg = {
  open: { settings: { size: 'short', suits: '1' }, w: 760, h: 1000, room: 700, dpr: 2.6 }, seeds: 100, fit: fit(true), css: '.z-controls{display:none!important}',
  choose: (s: any) => { const m = S.planned(s); return !m ? ['quit'] : m[2] ? ['play', m] : ['deal']; },
  tap: (e: Ev, c: Cap) => card(c, e.mv[1][0], e.mv[1][2]),
  gap: (e: Ev) => (cleared(e) ? 1.1 : 0.45),
};
const shot = film(cfg);
const pull = (c: Cap, e: Ev, k: number) => carry(c, card(c, e.mv[1][0], e.mv[1][2]), card(c, e.mv[1][1]), e, k, 0.55, (s) => s.cols);
const ok = (w: Ev[], n: number) => w.length === n && w.every((e) => e.mv[0] === 'play' && e.a.cols[e.mv[1][1]].length);
const lead = (e: Ev) => { const [f, , n] = e.mv[1]; const col = e.a.cols[f]; return S.rank(col[col.length - n]); };

const shots: Record<string, Shot> = {
  // Stack cards in order, starting with a seven on an eight.
  a: { n: 4, gap: 0.35, act: pull, rate: (e) => { const w = win(e, 4); return e.i > 2 && ok(w, 4) && lead(e) === 6 && wide(w) <= 5 && !w.some(cleared) ? 1 + w.filter(flipped).length + w.reduce((n, f) => n + f.mv[1][2], 0) / 4 : 0; } },
  // Finish a run and it leaves the table.
  b: { back: 2, n: 4, act: (c: Cap, e: Ev, k: number) => (k === 2 ? pull(c, e, k) : false), rate: (e) => { if (e.i < 2 || !cleared(e)) return 0; const w = win(ev(e.r, e.i - 2), 4); if (!ok(w, 4)) return 0; const left = w[3].b.cols.filter((c: any, i: number) => c.length && i >= Math.min(...cols(w)) && i <= Math.max(...cols(w))).length; return ok(w, 4) && wide(w) <= 6 && left >= 4 && w.filter(cleared).length === 1 ? 10 - Math.abs(e.mv[1][2] - 4) : 0; } },
  // The last run.
  c: { back: 3, seeds: 300, win: true, tail: 0.3, len: 3.2, fit: fit(true, true), gap: (e: Ev) => (e.end ? 0.6 : cleared(e) ? 1 : 0.7), rate: (e) => { if (!e.end) return 0; const w = win(ev(e.r, e.i - 3), 4); return ok(w, 4) && Math.min(...cols(w)) >= 3 && Math.max(...w.flatMap((f) => f.a.cols.map((c: any) => c.length))) <= 11 ? 10 - Math.abs(e.mv[1][2] - 5) : 0; } },
};

export default video({
  hook: 'Build a run from king down to ace',
  caption: 'Play a short one-deck game or the full two decks. Every deal can be won.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Put a seven on an eight' },
    { take: 'b', cap: 'A finished run leaves the table' },
    { take: 'c', cap: 'Clear every column to win' },
  ],
  find: { moments: look(cfg, shots) },
});
