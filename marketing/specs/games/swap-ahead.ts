import { video, type Take, type Cap } from 'kit';
import { cellOf, WATER, OFF } from 'repo/games/swap-ahead/path';

const OPEN = { w: 460, h: 760, css: '.z-board{padding-inline:10px!important;gap:18px!important}.z-board > .z-status{display:none!important}.z-dice-foot{visibility:hidden}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find swap-ahead` lists good ones. */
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
const kind = (m: Step) => { const l = m.after.last; return l.to === OFF ? 'H' : l.to === WATER ? 'W' : l.hit >= 0 ? (l.to > WATER ? 'K' : 'X') : '.'; };
const G: Game = {
  crop: ['.z-seats', '.sa-board', '.z-dice-row'],
  mine: (c, m) => aim(c, `[data-cell="${cellOf(m.move[1])}"]`, 0.3),
  gap: (m) => (kind(m) === 'K' ? 1.6 : kind(m) === '.' ? 1.1 : 1.35),
};
const tag = (m: Step) => (m.seat ? 'b' : 'a') + kind(m);

export default video({
  hook: 'Race home along an ancient Egyptian path',
  caption: 'This race adapts a reconstruction of an ancient Egyptian game. Two pieces side by side protect each other.',
  mood: 'ancient',
  takes: {
    a: play(36, 22, 3),
    b: play(72, 27, 3),
    c: play(102, -3, 3, { tail: 0.7 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Swap with a lone rival and go again' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Knock a rival back to the lotus' },
    { take: 'c', from: 0.1, to: 'end', cap: 'First to bring three pieces home wins' },
  ],
  find: {
    chain: (s) => search(s, 60, tag, (w) => (w[0].k >= 6 && /^aX aX a[.H]$/.test(w.map(tag).join(' ')) ? 1 : 0), 3),
    splash: (s) => search(s, 100, tag, (w) => (/^aK aH b\.$/.test(w.map(tag).join(' ')) ? 1 : 0), 3),
    finish: (s) => search(s, 150, tag, (w) => (w[2].last && tag(w[0]) === 'aH' ? 1 + w[2].after.path[20] : 0), 3),
  },
});
