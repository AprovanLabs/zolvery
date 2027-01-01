import { video, type Take, type Cap } from 'kit';
import { score } from 'repo/games/you-pick-first/rules';

const OPEN = { w: 440, h: 800, dpr: 2.4, css: '.z-board{padding-inline:10px!important}.y-empty{visibility:hidden}.y-controls,.y-bar{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find you-pick-first` lists good ones. */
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
const pile = (p: number) => `[data-pile="${p}"]`;
const G: Game = {
  crop: ['.z-seats', '.y-table'],
  async mine(c, m, o) {
    const [kind, v] = m.move;
    if (kind === 'take') {
      // Weigh the other pile first.
      const p = await c.mid(pile(1 - v));
      await c.page.mouse.move(p.x, p.y);
      await c.settle();
      await c.rec(0.7);
      return aim(c, pile(v), o.aim ?? 1);
    }
    // The board moves picked shapes to the right pile, which the rules keep second.
    for (const i of [0, 1, 2, 3]) if (!v.includes(i)) await press(c, `[data-grab="${i}"]`, 0.5);
    await c.rec(0.4);
  },
  gap: (m) => (m.move[0] === 'split' ? 0.7 : 2.2),
};
const gain = (m: Step, s = 0) => score(m.after.held[s]) - score(m.before.held[s]);
const tag = (m: Step) => (m.move[0] === 'split' ? JSON.stringify(m.after.piles) : `${gain(m)}/${gain(m, 1)}`);

export default video({
  hook: 'Split four shapes and let your rival pick',
  caption: 'You take turns dividing shapes into two piles. Whoever splits keeps the pile the other player leaves behind.',
  takes: {
    a: play(378, 4, 2, { gap: (m) => (m.seat ? 1.8 : 0.7), tail: 0.1 }),
    b: play(60, 10, 2, { aim: 1.1, gap: (m) => (m.seat ? 0.5 : 1.8), tail: 0.1 }),
    c: play(249, 14, 2, { aim: 1.1, gap: (m) => (m.seat ? 0.5 : 1.8), tail: 0.2 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'They pick one pile, you keep the other' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Your fifth star is worth 12 points' },
    { take: 'c', from: 0.1, to: 'end', cap: 'Fill two sets on the last split to win' },
  ],
  find: {
    big: (s) => search(s, 100, tag, ([x, y]) => (y.seat === 0 && x.k < 14 ? gain(y) : 0), 2),
    comeback: (s) => search(s, 300, tag, ([, y]) => (y.last && score(y.before.held[0]) < score(y.before.held[1]) ? gain(y) : 0), 2),
  },
});
