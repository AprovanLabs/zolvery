import { video, type Take, type Cap } from 'kit';

const OPEN = { w: 420, h: 800, dpr: 2.5, css: '.z-board{padding-inline:10px!important}.z-bar,.te-status,.te-bag{display:none!important}' };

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

/** Plays `n` moves of a seeded match from move `at`. `pnpm marketing tool find two-errands` lists good ones. */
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

/** Really clicks an element. */
async function press(c: Cap, t: any, wait = 0.3) {
  const l = (typeof t === 'string' ? c.loc(t) : t).first();
  if (!(await l.count())) { console.error('no target for press', String(t)); return; }
  await c.click(l);
  if (wait) await c.rec(wait);
}
/** Really clicks the element that makes the move. Sends the move itself if the click missed. */
async function act(c: Cap, t: any, m: Step) {
  const seq = () => c.ev(() => (window as any).cap.host.match.seq);
  const was = await seq();
  const l = (typeof t === 'string' ? c.loc(t) : t).first();
  if (await l.count()) await c.click(l);
  for (let k = 0; k < 6 && (await seq()) === was; k++) await c.settle(20);
  if ((await seq()) === was) { console.error('click missed', String(t)); await c.move(m.move); }
  return true;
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
const gain = (m: Step) => m.after.players[m.seat].points - m.before.players[m.seat].points;
const G: Game = {
  crop: ['.z-seats', '.te-stalls'],
  async mine(c, m, o) {
    const { stall, order } = m.move[1];
    await press(c, c.loc('.te-stall').nth(stall), o.aim ?? 0.5);
    return act(c, c.loc('.te-order').nth(order), m);
  },
  after: (c, m) => c.cue(m.seat ? 'tok' : 'place', 0.6),
  gap: (m) => (m.seat ? 1.25 : 0.8),
};
const tag = (m: Step) => `${m.seat ? 'b' : 'a'}${gain(m)}`;

export default video({
  hook: 'Shop the market and fill orders for points',
  caption: 'Two to four players send out two runners a round. Stalls and orders nobody takes get better each round.',
  takes: {
    a: play(246, 8, 3),
    b: play(11, 12, 2, { aim: 1.6, gap: (m) => (m.seat ? 1 : 1.1), tail: 0.3 }),
    c: play(229, 21, 3, { tail: 0.8 }),
  },
  parts: [
    { take: 'a', from: 0.1, to: 'end', cap: 'Collect goods, then trade them in' },
    { take: 'b', from: 0.1, to: 'end', cap: 'Orders left waiting earn a bigger tip',
      cam: [{ at: 0.5, z: 1.7, x: 0.72, y: 0.3, over: 0.6 }, { at: 'm0+0.1', z: 1, over: 0.6 }]  },
    { take: 'c', from: 0.1, to: 'end', cap: 'Your last errand puts you ahead' },
  ],
  find: {
    tip: (s) => search(s, 100, tag, ([x]) => (!x.seat && x.k >= 4 && x.before.stalls[x.move[1].stall].extra ? (x.after.last.order?.tip ?? 0) * 5 + gain(x) : 0), 2),
    comeback: (s) => search(s, 300, tag, ([x, , z]) => (z.last && !z.seat && z.before.players[0].points < z.before.players[1].points ? gain(z) + gain(x) / 2 : 0), 3),
  },
});
