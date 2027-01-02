// Gameplay of the games in runs/, which the toolkit compiles before recording.
import { open, sim, makes, type Cap, type Capture } from 'kit';
import { routes } from 'repo/packages/kit/src/play/flood';
import { grid } from 'repo/packages/kit/src/play/grid';

const YARD = 'ai-yard-scramble', BEES = 'ai-honeyline', HEDGE = 'ai-hedge-hoppers', CUP = 'ai-brimful';
const size = { w: 500, h: 800, room: 700, dpr: 2.2, speed: 'normal' };
const cell = (i: number) => `[data-cell="${i}"]`;

/** The first seed whose match has a stretch of `n` moves, starting on the first seat's turn, that rates best. */
async function best(slug: string, o: any, n: number, rate: (r: any, i: number) => number, seeds = 40) {
  const s = sim(slug);
  let top: any = null;
  for (let seed = 1; seed <= seeds; seed++) {
    const r = await s.play(await s.start({ ...o, seed }), undefined, 60);
    for (let i = 0; i + n < r.log.length; i++) {
      if (r.log[i].seat !== 0) continue;
      const v = rate(r, i);
      if (v > (top?.v ?? -Infinity)) top = { v, seed, i, r };
    }
  }
  return { ...top, open: { ...size, ...o, seed: top.seed, replay: top.r.log.slice(0, top.i) } };
}

const news = (r: any, i: number, n: number, what: string) => r.hist.slice(i + 1, i + n + 1).filter((m: any) => m.state.news === what).length;
const lively = (n: number) => (r: any, i: number) => {
  const s = r.hist[i].state;
  if (i < 4 || s.score[0] + s.score[1] < 2) return -1;
  return news(r, i, n, 'treat') * 2 + news(r, i, 1, 'treat') + news(r, i, n, 'chase') * 3 - Math.abs(s.score[0] - s.score[1]);
};

/** Crops from the top of `a` to the bottom of `b`, as wide as the game, with room around it. */
async function frame(c: Cap, a: string, b: string, pad = 16) {
  const r = await c.bounds([a, b, '.z-board > :first-child', '.z-board > :last-child'], 0), A = await c.box(a), B = await c.box(b);
  const x = Math.max(0, r.x - pad), y = Math.max(0, A.y - pad);
  c.setClip({ x, y, width: Math.min(c.w - x, r.width + 2 * pad), height: Math.min(c.h - y, B.y + B.height + pad + 4 - y) });
}

const go = (from: number, to: number) => ['go', { from, to }];

// ---- Yard Scramble: moves chosen so that something happens on camera.
const yard = grid(7), BUSHES = [15, 24, 33];
/** Every move open to the side to play, as the game's rules allow them. */
function moves(s: any) {
  const mine = s.turn * 2, rival = (c: number) => { const p = s.pos.indexOf(c); return p >= 0 && p >> 1 !== s.turn; };
  return [mine, mine + 1].flatMap((p) => routes(yard, s.pos[p], {
    open: (c) => !BUSHES.includes(c) && (!s.pos.includes(c) || (s.zoom[p] && rival(c))), halt: rival, most: s.zoom[p] ? 3 : 2,
  }).reached.map((to) => ({ from: s.pos[p] as number, to })));
}
type Want = 'treat' | 'chase' | 'near' | 'bait' | 'set';
const kindOf = (s: any, to: number) => (s.pos.includes(to) ? 'chase' : s.treats.includes(to) ? 'treat' : 'near');
/** Whether each side has a different treat in reach, so both can take one in turn. */
export function bothCanEat(s: any) {
  const eats = (turn: number) => moves({ ...s, turn }).map((m) => m.to).filter((c) => s.treats.includes(c));
  return eats(0).some((a) => eats(1).some((b) => a !== b));
}
/**
 * A move for the side to play that never ends the match. 'treat' and 'chase' take one when they can,
 * 'near' walks up to a treat without taking it, 'set' leaves each side one in reach, and 'bait' steps
 * within reach of a rival with zoomies.
 */
export function choose(s: any, want: Want) {
  const me = s.turn, far = routes(yard, s.treats, { open: (c) => !BUSHES.includes(c) }).steps;
  const hunter = s.zoom.findIndex(Boolean);
  const rate = ({ from, to }: { from: number; to: number }) => {
    const kind = kindOf(s, to), gain = kind === 'treat' || (kind === 'chase' && s.score[1 - me] > 0) ? 1 : 0;
    if (s.score[me] + gain >= 5) return -1e9;
    if (kind !== 'near') return kind === want ? 100 : want === 'chase' ? 50 : -100;
    const walk = yard.distance(from, to) * 0.3;
    const pos = s.pos.map((c: number) => (c === from ? to : c));
    if (want === 'set' && bothCanEat({ ...s, pos })) return 20 + walk;
    if (want === 'bait' && hunter >= 0) {
      return walk + (moves({ ...s, pos, turn: 1 - me }).some((m) => m.from === s.pos[hunter] && m.to === to) ? 20 : -yard.distance(to, s.pos[hunter]));
    }
    return walk - Math.abs(far[to] - (want === 'near' ? 1 : 0)) * 2;
  };
  const m = moves(s).reduce((a, b) => (rate(b) > rate(a) ? b : a));
  return go(m.from, m.to);
}

// ---- Honeyline: the fewest flights home, found by breadth-first search.
const DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1]];
function flight(s: any, from: number, d: number) {
  const path: number[] = [];
  let r = Math.floor(from / 7), c = from % 7;
  for (;;) {
    r += DIRS[d][0]; c += DIRS[d][1];
    const i = r * 7 + c;
    if (r < 0 || c < 0 || r > 6 || c > 6 || s.hedges.includes(i)) return path;
    path.push(i);
    if (i === s.hive) return path;
  }
}
export function route(s: any): { d: number; to: number; got: number }[] {
  const all = (1 << s.flowers.length) - 1;
  const queue: any[] = [{ at: s.hive, got: 0, way: [] }], seen = new Set([`${s.hive}:0`]);
  for (let q = 0; q < queue.length; q++) {
    const { at, got, way } = queue[q];
    for (let d = 0; d < 4; d++) {
      const path = flight(s, at, d);
      if (!path.length) continue;
      const to = path.at(-1)!;
      let mask = got;
      for (const i of path) { const f = s.flowers.indexOf(i); if (f >= 0) mask |= 1 << f; }
      const next = [...way, { d, to, got: mask === got ? 0 : 1 }];
      if (mask === all && to === s.hive) return next;
      if (!seen.has(`${to}:${mask}`)) { seen.add(`${to}:${mask}`); queue.push({ at: to, got: mask, way: next }); }
    }
  }
  return [];
}
/** A garden whose opening flights gather pollen. */
async function garden(from = 1) {
  const s = sim(BEES);
  for (let seed = from; ; seed++) {
    const o = { seed, daily: true };
    const way = route((await s.start(o)).state);
    if (way.length >= 9 && way.slice(0, 5).filter((w) => w.got).length >= 4) return { o, way };
  }
}

export const takes: Record<string, Capture> = {
  // The opening of a fresh match, unhurried: a cat grabs a treat, then chases a dog home.
  async 'mk-try'() {
    const line = [go(43, 29), go(1, 9), go(29, 22), go(9, 16), go(22, 16)];
    const c = await open(YARD, { ...size, speed: 'relaxed', seed: 1, names: ['You', 'Computer'], hold: true });
    await c.freeze(); await c.skip(1500, 100);
    await frame(c, '.z-board > :first-child', '.z-cells');
    await c.start('mk-try');
    await c.rec(2.2);
    for (const [k, move] of line.entries()) {
      const { from, to } = move[1] as any;
      if (k % 2 === 0) {
        await c.click(cell(from));
        await c.rec(0.9);
        const p = await c.mid(cell(to)); c.tap(p.x, p.y);
        c.mark('m' + k); await c.move(move);
      } else { await c.bot(move); c.mark('m' + k); }
      await c.rec(k % 2 ? 0.8 : 1.5);
    }
    await c.rec(1.5);
    await c.stop(); await c.close();
  },

  // Still boards for cards and posts.
  'mk-boards': makes(['mk-yard', 'mk-b-yard', 'mk-b-bees', 'mk-b-bees2', 'mk-b-pass', 'mk-b-cup'], async () => {
    const shot = async (slug: string, name: string, o: any, a: string, b = a, pad = 12) => {
      const c = await open(slug, { ...size, ...o });
      await c.freeze(); await c.skip(1500, 100);
      await frame(c, a, b, pad);
      await c.still(name); await c.close();
    };
    const mid = await best(YARD, { level: 'medium' }, 6, lively(6));
    await shot(YARD, 'mk-yard', { ...mid.open, keepYou: true }, '.z-board > :first-child', '.z-cells', 16);
    const y = await best(YARD, { level: 'medium' }, 4, lively(4));
    await shot(YARD, 'mk-b-yard', { ...y.open, replay: y.r.log.slice(0, y.i + 1) }, '.z-cells');
    const g = await garden();
    const flown = (w: any[], k: number) => w.slice(0, k).map((x) => ({ seat: 0, move: ['fly', x.d] }));
    await shot(BEES, 'mk-b-bees', { ...g.o, replay: flown(g.way, 3) }, '.z-cells');
    const g2 = await garden(g.o.seed + 1);
    await shot(BEES, 'mk-b-bees2', { ...g2.o, day: '2027-01-02', replay: flown(g2.way, 2) }, '.z-cells');
    const h = await best(HEDGE, { shared: true }, 2, (r, i) => (i > 24 ? -1 : r.hist[i].state.fences.filter(Boolean).length), 8);
    await shot(HEDGE, 'mk-b-pass', h.open, '.garden .z-edges');
    const k = await best(CUP, { level: 'medium' }, 2, (r, i) => (i > 2 && r.hist[i].state.total > 8 && r.hist[i].state.total < 16 ? 1 : -1), 5);
    await shot(CUP, 'mk-b-cup', { ...k.open, h: 820, room: 760 }, '.z-board > :nth-child(2)', '.z-hand');
  }),
};
