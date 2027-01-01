import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 440, h: 600, dpr: 2.5, css: '.z-board{gap:14px!important}.z-board > .z-status{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find mancala` lists good ones. */
function play(seed: number, at: number, n: number, o: Opts = {}): Take {
  let r: any, i = 0;
  return {
    open: { level: 'easy', speed: 'brisk', w: 480, h: 860, dpr: 2.25, ...OPEN, ...o.open, seed },
    async prepare(s, op) {
      r = await s.play(await s.start(op), undefined, at < 0 ? (o.max ?? 600) : at + n, o.line ? (_: any, __: number, k: number) => ['sow', o.line[k]] : G.choose);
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
  crop: ['.z-seats', '.m-board'],
  pad: 10,
  mine: (c, m) => aim(c, `[data-at="${m.move[1]}"]`, m.last ? 0.8 : 0.3),
  gap: (m) => 0.9 + 0.08 * m.before.ring[m.move[1]] + (m.after.last.captured ? 0.4 : 0),
};
// A legal game that ends with a 12-stone capture, turning 13 to 19 into a 29 to 19 win.
const COMEBACK = [2, 0, 9, 10, 5, 10, 2, 11, 1, 7, 12, 0, 9, 3, 10, 9, 5, 4, 9, 0, 7, 1, 3, 11, 5, 7, 4, 0, 9, 5, 1, 12, 2];
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${m.before.ring[m.move[1]]}${m.after.last.again ? 'R' : m.after.last.captured ? 'X' + m.after.last.captured : ''}`;

export default video({
  hook: 'Drop stones one by one around the board',
  caption: 'Mancala is the name for a whole family of games played by sowing seeds or stones around a board.',
  takes: {
    a: play(27, 6, 3),
    b: play(29, 10, 3, { tail: 0.6 }),
    c: play(1, -3, 3, { line: COMEBACK, gap: (m) => (m.last ? 1.8 : 0.8), tail: 0.3 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'End in your store and go again' },
    { take: 'b', from: 0.1, to: 'end', cap: 'End in an empty pit to capture' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Capture 12 stones to win from behind' },
  ],
  find: {
    chain: (s) => search(s, 60, tag, (w) => (w[0].k >= 4 && !w[0].seat && w[0].after.last.again && w[1].after.last.again ? 1 : 0), 3),
    capture: (s) => search(s, 60, tag, (w) => (!w[0].seat && w[0].after.last.captured >= 6 ? w[0].after.last.captured + w[2].after.last.captured : 0), 3),
  },
});
