import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 500, css: '.z-board{padding-inline:10px!important;gap:16px!important}.w-hint{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find samewind` lists good ones. */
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
  crop: ['.z-seats', '.z-cells'],
  mine: (c, m, o) => aim(c, `[data-cell="${m.move[1]}"]`, o.aim ?? 0.6),
  gap: 1.05,
};
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.after.last.caught.join('/')}`;
const len = (m: Step, seat: number) => m.after.last.paths[seat].length - 1;

export default video({
  hook: 'One wind carries both boats the same way',
  caption: 'Each boat catches every fish it sails over, no matter who chose the move. You get six moves each.',
  takes: {
    a: play(268, 4, 3),
    b: play(525, 6, 3),
    c: play(115, 10, 2, { aim: 0.8, gap: 1.4, tail: 0.5 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Sail over fish to score points' },
    { take: 'b', from: 0.1, to: 'end', cap: "Stop your rival's boat against a rock" },
    { take: 'c', from: 0.1, to: 'end', cap: 'One last catch takes the lead' },
  ],
  find: {
    rock: (s) => search(s, 300, tag, ([x, , z]) => {
      const p = x.after.last.paths[1], d = p[1] - p[0], next = p.at(-1) + d;
      const rock = x.before.sea[next] === -1 && (Math.abs(d) === 6 || Math.floor(next / 6) === Math.floor(p.at(-1) / 6));
      return !x.seat && x.k >= 2 && x.k < 8 && rock && len(x, 1) < len(x, 0) && !x.after.last.caught[1] ? x.after.last.caught[0] + z.after.last.caught[0] : 0;
    }, 3),
    comeback: (s) => search(s, 100, tag, ([x, y]) => (y.last && !x.seat && x.before.scores[0] <= x.before.scores[1] ? x.after.last.caught[0] : 0), 2),
  },
});
