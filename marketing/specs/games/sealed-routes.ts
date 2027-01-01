import { video, type Take, type Cap } from 'kit';
import { travel, tally } from 'repo/games/sealed-routes/rules';
import { crosses } from 'repo/games/sealed-routes/map';

const OPEN = { w: 440, h: 900, dpr: 2.5, css: '.z-board.sealed-routes{padding:10px!important;gap:10px!important}.sealed-routes .sr-hint,.sr-reveal .z-choice,.sealed-routes .z-private-head button{display:none!important}' };

type Step = { k: number; seat: number; move: any; before: any; after: any; last: boolean };
type Opts = {
  /** Seconds after each move. */
  gap?: number | ((m: Step) => number);
  lead?: number;
  tail?: number;
  open?: Record<string, any>;
  [k: string]: any;
};

type Game = {
  crop?: string[]; pad?: number; extra?: number; full?: boolean;
  gap?: number | ((m: Step) => number);
  choose?: (m: any, seat: number, i: number) => any;
  setup?: (c: Cap, o: Opts, state: any) => any;
  /** Input shown before each of your moves. Return true when it made the move itself. */
  mine?: (c: Cap, m: Step, o: Opts) => any;
  theirs?: (c: Cap, m: Step, o: Opts) => any;
  after?: (c: Cap, m: Step, o: Opts) => any;
};

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find sealed-routes` lists good ones. */
function play(seed: number, at: number, n: number, o: Opts = {}): Take {
  let r: any, i = 0;
  return {
    open: { level: 'easy', speed: 'brisk', w: 480, h: 860, dpr: 2.25, ...OPEN, ...o.open, seed },
    async prepare(s, op) {
      r = await s.play(await s.start(op), undefined, at < 0 ? (o.max ?? 600) : at + n, G.choose);
      i = at < 0 ? r.log.length + at : at;
      return { replay: r.log.slice(0, i), hold: true };
    },
    async setup(c) {
      await c.skip(1200, 100);
      await G.setup?.(c, o, r.hist[i].state);
      const crop = o.crop ?? G.crop;
      if (crop) await c.around(crop, G.pad ?? 10, G.extra ?? 0, G.full ?? false);
    },
    async play(c) {
      await c.rec(o.lead ?? 0.3);
      for (let k = 0; k < n && i + k < r.log.length; k++) {
        const j = i + k;
        const m: Step = { k, ...r.log[j], before: r.hist[j].state, after: r.hist[j + 1].state, last: !!r.hist[j + 1].result };
        if (m.seat === 0) {
          const done = await G.mine?.(c, m, o);
          c.mark('m' + k);
          if (done !== true) await c.move(m.move);
        } else {
          await G.theirs?.(c, m, o);
          c.mark('m' + k);
          await c.bot(m.move);
        }
        await G.after?.(c, m, o);
        const g = o.gap ?? G.gap ?? 1;
        await c.rec(typeof g === 'number' ? g : g(m));
      }
      await c.rec(o.tail ?? 0.4);
    },
  };
}

/** Shows the game's own preview of a move, as hovering does. */
async function aim(c: Cap, t: any, wait = 0.4) {
  const p = await c.mid(typeof t === 'string' ? t : t.first());
  await c.page.mouse.move(p.x, p.y);
  await c.settle();
  c.tap(p.x, p.y);
  await c.rec(wait);
  await c.page.mouse.move(1, 1);
  await c.settle();
}
/** Really clicks an element. */
async function press(c: Cap, t: any, wait = 0.3) {
  const l = (typeof t === 'string' ? c.loc(t) : t).first();
  if (!(await l.count())) { console.error('no target for press', String(t)); return; }
  await c.click(l);
  if (wait) await c.rec(wait);
}
/** Plays seeds and lists those the first seat wins, with each move tagged. */
async function search(s: any, seeds: number, tag: (m: Step) => string, score: (w: Step[], r: any) => number, n: number, o: any = {}) {
  const out: any[] = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const r = await s.play(await s.start({ level: 'easy', ...OPEN, ...o, seed }), undefined, 600, G.choose);
    if (r.match.result?.winners?.[0] !== 0) continue;
    const all: Step[] = r.log.map((l: any, j: number) => ({ k: j, ...l, before: r.hist[j].state, after: r.hist[j + 1].state, last: j === r.log.length - 1 }));
    for (let i = 0; i + n <= all.length; i++) {
      const w = all.slice(i, i + n), v = score(w, r);
      if (v > 0) out.push([v, seed, i, w.map(tag).join(' ')]);
    }
  }
  out.sort((a, b) => b[0] - a[0]);
  for (const x of out.slice(0, 10)) console.log(x.join(' | '));
}
const road = (e: number) => `[data-line="${e}"]`;
const joined = (m: Step) => m.after.routes[0].filter((q: any, k: number) => travel(m.after, 0, q).done && !(m.before.routes[0][k] && travel(m.before, 0, q).done)).length;
const G: Game = {
  crop: ['.z-seats', '.z-edges', '.sr-routes'],
  pad: 14,
  async mine(c, m, o) {
    const roads: number[] = m.move[1].roads;
    const f = o.focus?.[m.k];
    if (f !== undefined) await press(c, c.loc('.sr-route').nth(f), o.look ?? 0.7);
    if (roads.length === 2) await press(c, road(roads[0]), 0.45);
    await aim(c, road(roads.at(-1)!), o.aim ?? 0.35);
  },
  gap: (m) => (m.seat ? 0.8 : 0.9),
};
// Scores only appear at the end, so the first two parts leave the players out.
const MAP = { crop: ['.z-edges', '.sr-routes'], open: { css: OPEN.css + '.z-seats{display:none!important}' } };
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.move[1].roads.length}+${joined(m)}`;

export default video({
  hook: 'Claim roads between your secret towns',
  caption: 'Everyone starts with three secret routes on the same map. A route you leave unfinished costs you its points.',
  takes: {
    a: play(37, 4, 3, { focus: { 0: 2 }, tail: 0.5, ...MAP }),
    b: play(63, 5, 3, { focus: { 1: 2 }, look: 0.9, aim: 0.6, gap: (m) => (m.seat ? 0.9 : 1.3), ...MAP }),
    c: play(128, 10, 2, { aim: 0.7, gap: (m) => (m.seat ? 2 : 1.2), tail: 0.3 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Take two short roads each turn' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Only two bridges cross the river' },
    { take: 'c', from: 0.1, to: 'end', cap: 'One last road finishes your four routes' },
  ],
  find: {
    bridge: (s) => search(s, 150, tag, ([m]) => {
      const e = m.move[1].roads[0], s = m.before;
      return !m.seat && e !== undefined && s.divide.kind === 'river' && crosses(s.divide, s.roads[e][0], s.roads[e][1]) ? joined(m) : 0;
    }, 1),
    finale: (s) => search(s, 200, tag, ([x, y]) => (y.last && !x.seat && tally(y.after, y.after.routes).done[0] === y.after.routes[0].length ? joined(x) : 0), 2),
  },
});
