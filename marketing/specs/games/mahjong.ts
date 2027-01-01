import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 580, h: 900, dpr: 2, css: '.z-board{gap:10px!important;padding:10px!important}.z-bar,.mj-hint{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find mahjong` lists good ones. */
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
const G: Game = {
  async setup(c, o) {
    const b = await c.bounds(['.mj-table', '.z-hand'], 8, 12);
    c.setClip(b);
    // Keep the winning hand in the middle of the same frame.
    if (o.end) await c.frame.addStyleTag({ content: `.z-board:has(.mj-end){min-height:${b.y + b.height}px!important;justify-content:center!important}` });
  },
  async mine(c, m, o) {
    if (m.move[0] === 'discard') {
      const t = c.loc(`.z-hand [data-card="${m.move[1]}"]`);
      await press(c, t, o.hold ?? 0.45);
      await tap(c, t, 0.1);
    } else {
      await c.rec(o.think ?? 0.8);
      await tap(c, '.mj-act button', 0.15);
    }
  },
  gap: (m) => (m.move[0] === 'claim' ? 1 : m.seat ? 0.6 : 0.7),
};
const tag = (m: Step) => `${m.seat}:${m.move[0] === 'claim' ? m.move[1].take : m.move[0]}`;

export default video({
  hook: 'Build four sets and a pair to win',
  caption: 'Four players draw and discard tiles, and you can take a tile someone else just threw away.',
  takes: {
    a: play(68, 8, 5, { gap: (m) => (m.seat ? 0.5 : 0.6) }),
    b: play(41, 17, 3, { lead: 0.4, think: 1.1, gap: (m) => (m.move[0] === 'claim' ? 1.2 : 0.6) }),
    c: play(260, -4, 4, { end: true, hold: 0.5, think: 0.7, gap: (m) => (m.seat ? 0.6 : 0.5), tail: 1.5 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Discard one tile and draw another' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Claim a discarded dragon for a set' },
    { take: 'c', from: 0.1, to: 'end', cap: 'The last tile you need wins the hand' },
  ],
  find: {
    claim: (s) => search(s, 80, tag, ([x, y, z]) =>
      x.k > 8 && x.move[0] === 'discard' && !y.seat && y.move[1]?.take === 'three' && y.before.offers.filter((o: any) => o.length).length === 1 && z.move[0] === 'discard' ? 1 : 0, 3),
    win: (s) => search(s, 300, tag, (w) =>
      w[3].last && !w[0].seat && w.slice(0, 3).every((m) => m.move[0] === 'discard') ? w[3].after.won.points : 0, 4),
  },
});
