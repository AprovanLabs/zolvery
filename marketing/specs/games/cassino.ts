import { video, type Take, type Cap } from 'kit';
import * as K from 'repo/games/cassino/rules';
import { worthOf } from 'repo/games/cassino/bot';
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

/** The play the table offers first for a card. */
const offer = (s: any, card: any) => K.actsFor(s.hands[0], s.spots, 0, card).filter((a) => a.on.length)
  .map((a) => { const r = K.apply(s.spots, 0, a); return { a, g: a.build === undefined ? 100 + worthOf(r.took) : worthOf(r.used) }; })
  .sort((x, y) => y.g - x.g)[0]?.a;
const hand = (e: Ev) => `.z-hand [data-card="${e.mv[1].card}"]`;
const cfg = {
  seeds: 80, crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status,.cs-acts{display:none!important}',
  choose: async (s: any, seat: number, _: number, bot: any) => { const m = await bot(); const o = !seat && m[1]?.on?.length && offer(s, m[1].card); return o ? ['play', o] : m; },
  tap: hand,
  act: async (c: Cap, e: Ev) => { if (e.mv[1].on.length) await press(c, hand(e), 0.8); },
  gap: (e: Ev) => (e.seat && e.b.plays.at(-1).kind === 'take' ? 1.5 : 0.7),
};
const shot = film(cfg);
const last = (e: Ev) => e.b.plays.at(-1);
const on = (e: Ev) => e.a.spots.filter((s: any) => e.mv[1].on.includes(s.cards[0]));
const mine = (e: Ev) => !e.seat && e.mv[0] === 'play' && !e.end;

const shots: Record<string, Shot> = {
  // Take two cards that add up to mine.
  a: { n: 3, rate: (e) => {
    if (!mine(e) || e.mv[1].build || last(e).sweep || e.a.spots.length > 7) return 0;
    const w = span(e, 3);
    return w.length && e.a.hands[0].length >= 3 && w[2].a.hands[0].length >= 2 && on(e).length === 2 && on(e).every((s: any) => s.owner === null && s.value > 1 && s.value < K.value(e.mv[1].card)) && last(w[2]).kind === 'take' && !w[2].end ? 1 + last(w[2]).cards.length : 0;
  } },
  // Build a total and take it next turn.
  b: { n: 3, rate: (e) => {
    if (!mine(e) || !e.mv[1].build || on(e).length !== 1 || on(e)[0].owner !== null || e.mv[1].card[0] === 'A') return 0;
    const w = span(e, 3);
    if (!w.length || e.a.hands[0].length < 3 || w[2].end || last(w[1]).kind !== 'lay') return 0;
    return last(w[2]).kind === 'take' && last(w[2]).cards.includes(e.mv[1].card) ? 1 + e.mv[1].build : 0;
  } },
  // A last capture, then the scores.
  c: { back: 2, win: true, tail: 1.6, gap: (e) => (e.end ? 1.3 : e.seat && last(e).kind === 'take' ? 1.4 : 0.5), rate: (e) => (e.end && last(ev(e.r, e.seat ? e.i - 1 : e.i)).kind === 'take' && e.b.tally[0].cards > e.b.tally[1].cards ? e.b.tally[0].points - e.b.tally[1].points : 0) },
};

export default video({
  hook: 'Go fishing for cards on the table',
  caption: 'A two-player fishing game. The ten of diamonds is worth two points and every ace is worth one.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Take two cards that add up to yours' },
    { take: 'b', cap: 'Build a total now and take it later' },
    { take: 'c', cap: 'Most cards is worth three points' },
  ],
  find: { moments: look(cfg, shots) },
});
