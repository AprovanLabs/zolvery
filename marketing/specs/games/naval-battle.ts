import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 460, h: 900, css: '.z-board{gap:12px!important;padding-inline:10px!important}.n-hint{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find naval-battle` lists good ones. */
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
      if (G.crop) await c.around(G.crop, G.pad ?? 10, G.extra ?? 0, G.full ?? false);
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
  crop: ['.z-seats', '.n-sea'],
  async setup(c, o) {
    if (!o.end) return;
    // The finished game swaps in two small boards. Keep the big one, so the last ship sinks where it was hit.
    await c.ev(() => {
      const R = (window as any).cap.rules, call = R.call.bind(R);
      R.call = async (op: string, a: any) => {
        const r = await call(op, a);
        if (op !== 'move' || !r.ok || !r.match.result) return r;
        return { ...r, match: { ...r.match, result: null, turn: [1], state: { ...r.match.state, winner: null, turn: 1 } } };
      };
    });
  },
  mine: (c, m) => tap(c, `.n-sea [data-cell="${m.move[1]}"]`, 0.2),
  after(c, m) {
    const { hit, sank } = m.after.last;
    if (m.seat) return;
    if (sank !== null) { c.cue('crash', 0.9); c.cue(m.last ? 'win' : 'knockHeavy', 0.8, 0, 0.2); }
    else c.cue(hit ? 'hit' : 'splash', 0.8);
  },
  gap: (m) => (m.seat ? 0.2 : m.after.last.sank !== null ? 1.3 : 1),
};
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.after.last.sank !== null ? 'S' + m.after.last.sank : m.after.last.hit ? 'H' : '.'}`;
const run = (w: Step[]) => !w[0].seat && w[0].after.last.hit && w[2].after.last.hit && w[0].after.last.sank === null && w[2].after.last.sank === null;

export default video({
  hook: 'Find and sink five hidden ships',
  caption: 'Hide your own fleet, then take turns firing into enemy waters one square at a time.',
  takes: {
    a: play(33, 24, 5),
    b: play(23, 42, 5),
    c: play(136, -5, 5, { end: true, tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'After a hit, fire right beside it' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Three hits sink their submarine' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Sink the last ship to win' },
  ],
  find: {
    sink: (s) => search(s, 60, tag, (w) => (w[0].k > 20 && run(w) && w[4].after.last.sank !== null ? (w[4].last ? 2 : 1) : 0), 5),
  },
});
