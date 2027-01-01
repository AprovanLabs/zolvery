import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 500, h: 700, dpr: 2.25, css: '.z-board{padding-inline:10px!important}.u-hint{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find upslope` lists good ones. */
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
  async setup(c) { c.setClip(await c.between('.z-seats', c.loc('.u-climb').last(), 10)); },
  mine: (c, m) => tap(c, `[data-at="${m.move[1]}"] b`, 0.25),
  after: (c, m) => c.cue(gain(m) ? 'place' : 'tok', 0.7),
  gap: (m) => (m.seat ? 0.7 : 0.9),
};
const gain = (m: Step) => m.after.scores[m.seat] - m.before.scores[m.seat];
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.after.taken[m.seat].at(-1)}${gain(m) ? '' : 'x'}`;

export default video({
  hook: 'Score by taking a higher tile each turn',
  caption: 'Two players share twenty tiles in five stacks, and everyone can see what lies underneath.',
  takes: {
    a: play(226, 6, 5),
    b: play(350, 6, 5),
    c: play(196, 16, 4, { gap: (m) => (m.seat ? 0.9 : 1.1), tail: 0.6 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Climb from 7 to 9 to 10' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Drop to 1 to start a new climb' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Your last tile wins it from behind' },
  ],
  find: {
    climb: (s) => search(s, 300, tag, (w) => (!w[0].seat && w[0].k >= 4 && gain(w[0]) && gain(w[2]) && gain(w[4]) ? gain(w[0]) + gain(w[2]) + gain(w[4]) : 0), 5),
    comeback: (s) => search(s, 400, tag, ([, , z, e]) => (e.last && z.before.scores[0] <= z.before.scores[1] ? gain(z) : 0), 4),
  },
});
