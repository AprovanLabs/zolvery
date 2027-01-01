import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 480, h: 860, css: '.z-board{padding-inline:10px!important;gap:14px!important}.z-board > .z-status{display:none!important}.z-dice-foot{visibility:hidden}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find yut-nori` lists good ones. */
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
const G: Game = {
  crop: ['.z-seats', '.yn-board', '.z-dice-row'],
  mine: (c, m) => aim(c, `[data-cell="${m.move[1] || 31}"]`, 0.3),
  gap: (m) => (m.after.last.taken ? 1.5 : m.seat ? 1.1 : 1.3),
};
const tag = (m: Step) => { const l = m.after.last; return (m.seat ? 'b' : 'a') + (l.taken ? 'X' + l.taken : l.to === 30 ? 'H' + l.moved : '.'); };

export default video({
  hook: "Korea's Lunar New Year race game",
  caption: 'Families in Korea play Yut Nori over the Lunar New Year, throwing four wooden sticks to move their pieces.',
  takes: {
    a: play(185, 20, 3),
    b: play(10, 18, 3),
    c: play(46, -3, 3, { tail: 0.7 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Stop on a corner to take the shortcut' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Send their whole stack back to start' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Stack your three and bring them home' },
  ],
  find: {
    stack: (s) => search(s, 100, tag, ([x]) => (!x.seat && x.k >= 6 ? x.after.last.taken : 0), 3),
    finish: (s) => search(s, 100, tag, ([x, , z]) => (z.last && !x.seat ? z.after.last.moved : 0), 3),
  },
});
