import { video, type Take, type Cap } from 'kit';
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


const cfg = {
  open: { settings: { target: '0' } }, seeds: 40,
  crop: ['.z-seats', '.z-table', '.z-hand'], css: '.z-status{display:none!important}',
  gap: (e: Ev) => (e.b.trick.length ? 0.7 : 1.8),
};
const shot = film(cfg);
/** Scores each finished trick and films it, starting after a rival's lead. */
const trick = (f: (t: any[], w: number, mine: string, e: Ev) => number, keep = 0) => (e: Ev) => {
  if (e.mv[0] !== 'play' || e.b.trick.length) return 0;
  const { plays: t, winner: w } = e.b.lastTrick;
  const sc = f(t, w, t.find((p: any) => p.seat === 0)?.card, e);
  const skip = keep ? 0 : t[0].seat ? 1 : 0;
  return sc > 0 ? [sc, e.i - t.length + 1 + skip - keep, t.length - skip + keep] : 0;
};
const val = (c: string) => '23456789TJQKA'.indexOf(c[0]);
const mid = (e: Ev) => e.a.history.length >= 8 && e.a.history.length < 40 && e.a.bids[0] > 0 && e.a.bids[2] > 0;
const of = (t: any[], s: number) => t.find((p) => p.seat === s).card;

const shots: Record<string, Shot> = {
  // Out of the suit led, trump a high card with a spade.
  a: { rate: trick((t, w, m, e) => (mid(e) && !w && t[0].seat && t[0].card[1] !== 'S' && m[1] === 'S' && t.filter((p) => p.card[1] === 'S').length === 1 ? 1 + Math.max(...t.filter((p) => p.card[1] === t[0].card[1]).map((p) => val(p.card))) : 0)) },
  // Throw a low card under the partner's winning one.
  b: { rate: trick((t, w, m, e) => (mid(e) && w === 2 && t[0].seat && m[1] === t[0].card[1] && of(t, 2)[1] === m[1] && val(m) < 6 && e.a.hands[0].length > 5 ? 1 + val(of(t, 2)) - val(m) : 0)) },
  // Win the last trick and make the bid.
  c: { win: true, tail: 1.8, len: 5, gap: (e) => (e.b.trick.length ? 0.5 : 1.6), rate: trick((t, w, m, e) => {
    const k = e.b.scored?.sides;
    return e.end && !w && k[0].took >= k[0].bid && k[0].bid >= 6 && !e.a.bids.includes(0) ? k[0].total - k[1].total / 2 + 50 : 0;
  }) },
};

export default video({
  hook: 'Team up with your partner to take tricks',
  caption: 'Bid how many tricks you and your partner will take, then use your spades to get there.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Can\'t follow suit? Trump with a spade' },
    { take: 'b', cap: 'Let your partner win this one' },
    { take: 'c', cap: 'Make your bid for 10 points a trick' },
  ],
  find: { moments: look(cfg, shots) },
});
