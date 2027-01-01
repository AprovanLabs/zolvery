import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 500, h: 860, css: '.z-board{padding-inline:10px!important;gap:14px!important}.z-bar,.z-controls{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find thief-in-fresh-snow` lists good ones. */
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

/** Marks a touch on an element and waits a moment. */
async function tap(c: Cap, t: any, wait = 0.15) {
  const l = (typeof t === 'string' ? c.loc(t) : t).first();
  if (!(await l.count())) { console.error('no target for tap', String(t)); return; }
  const p = await c.mid(l);
  c.tap(p.x, p.y);
  if (wait) await c.rec(wait);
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
const kind = (m: Step) => m.after.news.kind;
const G: Game = {
  crop: ['.z-seats', '.z-cells'],
  async mine(c, m, o) {
    const to = `[data-cell="${m.move[1].at(-1)}"]`;
    await press(c, to, o.look ?? 0.5);
    await tap(c, to, 0.1);
  },
  gap: (m) => 0.6 + 0.25 * m.after.news.prints + (kind(m) === 'move' ? 0.1 : 0.6),
};
const tag = (m: Step) => (m.seat ? 'b' : 'a') + kind(m)[0] + m.after.news.prints;

export default video({
  hook: 'Track a hidden fox by its prints in snow',
  caption: 'Two hidden foxes hunt for five eggs. Snow keeps your footprints, but rock and the stream leave none.',
  takes: {
    a: play(74, 6, 3),
    b: play(155, 9, 2, { look: 0.9, gap: (m) => (m.seat ? 1.4 : 1.8), tail: 0.4 }),
    c: play(28, -2, 2, { look: 0.8, gap: 1.6, tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.3, to: 'end', cap: 'Sneak up to three squares for an egg' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Follow the prints and steal an egg' },
    { take: 'c', from: 0.1, to: 'end', cap: 'One last steal wins the game' },
  ],
  find: {
    track: (s) => search(s, 200, tag, ([x, y]) => (x.seat && kind(x) === 'move' && kind(y) === 'steal' ? x.after.news.prints : 0), 2),
    last: (s) => search(s, 60, tag, ([x, y]) => (y.last && x.seat && kind(y) === 'steal' ? y.move[1].length : 0), 2),
  },
});
