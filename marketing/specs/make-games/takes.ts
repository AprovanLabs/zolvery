// Gameplay of the games in runs/, which the toolkit compiles before recording.
import { open, sim, makes, type Cap, type Capture } from 'kit';
import { routes } from 'repo/packages/kit/src/play/flood';
import { grid } from 'repo/packages/kit/src/play/grid';

const YARD = 'ai-yard-scramble', BEES = 'ai-honeyline', HEDGE = 'ai-hedge-hoppers', CUP = 'ai-brimful', WORDS = 'ai-scramblewell';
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

/** Opens a game and crops it from the top of `a` to the bottom of `b`, as wide as what it draws there. */
async function begin(slug: string, o: any, b = '.z-cells', a = '.z-board > :first-child', pad = 14) {
  const c = await open(slug, { ...size, ...o });
  await c.ev(() => { document.getElementById('stage')!.style.marginTop = '24px'; });
  await c.freeze(); await c.skip(1500, 100);
  const A = await c.box(a), B = await c.box(b), Z = await c.box('.z-board'), top = A.y, bottom = B.y + B.height;
  const [x0, x1] = await c.fev(([t, d]) => {
    let l = 1e9, r = 0;
    const off = document.querySelector('.z-board')!.getBoundingClientRect().top;
    for (const e of document.querySelectorAll('.z-board *')) {
      const q = e.getBoundingClientRect();
      if (q.width < 4 || q.height < 4 || q.top - off < t - 2 || q.bottom - off > d + 2) continue;
      const st = getComputedStyle(e);
      const drawn = !e.children.length || e.tagName === 'svg' || e.tagName === 'BUTTON' || st.backgroundColor !== 'rgba(0, 0, 0, 0)' || parseFloat(st.borderLeftWidth) > 0;
      if (drawn) { l = Math.min(l, q.left); r = Math.max(r, q.right); }
    }
    return [l, r];
  }, [top - Z.y, bottom - Z.y]);
  const x = Math.max(0, x0 - pad);
  c.setClip({ x, y: top - pad, width: Math.min(c.w, x1 + pad) - x, height: bottom - top + 2 * pad + 6 });
  return c;
}
const tapAt = async (c: Cap, sel: string) => { const p = await c.mid(sel); c.tap(p.x, p.y); };

/** Plays moves of a pre-played match on camera, `gap` seconds apart. The first seat's moves show a tap. */
async function play(c: Cap, log: any[], gap: number, where: (mv: any) => string) {
  for (const [k, { seat, move }] of log.entries()) {
    c.mark('m' + k);
    if (seat === 0) { await tapAt(c, where(move)); await c.rec(0.15); await c.move(move); }
    else await c.bot(move);
    await c.rec(gap);
  }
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
const kindOf = (s: any, to: number) => (s.pos.includes(to) ? 'chase' : s.treats.includes(to) ? 'treat' : 'near');
/** A move for the side to play that never ends the match. With 'treat' it takes one when it can; with 'near' it walks up to one. */
export function choose(s: any, want: 'treat' | 'near') {
  const me = s.turn, far = routes(yard, s.treats, { open: (c) => !BUSHES.includes(c) }).steps;
  const rate = ({ from, to }: { from: number; to: number }) => {
    const kind = kindOf(s, to), gain = kind === 'treat' || (kind === 'chase' && s.score[1 - me] > 0) ? 1 : 0;
    if (s.score[me] + gain >= 5) return -1e9;
    if (kind !== 'near') return kind === want ? 100 : -100;
    return yard.distance(from, to) * 0.3 - Math.abs(far[to] - (want === 'near' ? 1 : 0)) * 2;
  };
  const m = moves(s).reduce((a, b) => (rate(b) > rate(a) ? b : a));
  return go(m.from, m.to);
}

/**
 * Three moves in which the side to play grabs a treat, the other side steps within reach, grabbing
 * a treat of its own if it can, and the first side chases it home. Null when there are none.
 */
export function combo(s: any) {
  const me = s.turn, them = 1 - me;
  if (s.score[me] > 2 || s.score[them] > 3) return null;
  const moved = (st: any, m: any) => ({ ...st, pos: st.pos.map((c: number) => (c === m.from ? m.to : c)), treats: st.treats.filter((c: number) => c !== m.to) });
  let found: any = null, top = -1;
  for (const a of moves(s)) {
    if (kindOf(s, a.to) !== 'treat') continue;
    const p = s.pos.indexOf(a.from), mid = { ...moved(s, a), turn: them, zoom: s.zoom.map(() => false) };
    for (const b of moves(mid)) {
      if (kindOf(s, b.to) === 'chase') continue;
      const last = { ...moved(mid, b), turn: me, zoom: s.zoom.map((_: any, i: number) => i === p) };
      if (!moves(last).some((m) => m.from === a.to && m.to === b.to)) continue;
      const v = (kindOf(s, b.to) === 'treat' ? 10 : 0) + yard.distance(a.from, a.to) + yard.distance(b.from, b.to) + yard.distance(a.to, b.to) * 0.5;
      if (v > top) { top = v; found = [go(a.from, a.to), go(b.from, b.to), go(a.to, b.to)]; }
    }
  }
  return found as any[] | null;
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

const flown = (w: any[], k: number) => w.slice(0, k).map((x) => ({ seat: 0, move: ['fly', x.d] }));

export const takes: Record<string, Capture> = {
  // A cat grabs a treat, a dog steps up, and the cat chases it home.
  async 'mk-try'() {
    const s = sim(YARD);
    let f: any = null;
    for (let seed = 1; seed <= 60 && !f; seed++) {
      const r = await s.play(await s.start({ seed }), undefined, 16);
      for (let i = 4; i < r.log.length && !f; i += 2) {
        const st = r.hist[i].state, line = st.score[1] >= 1 && combo(st);
        if (line && st.treats.includes(line[1][1].to)) f = { seed, replay: r.log.slice(0, i), line };
      }
    }
    const c = await begin(YARD, { seed: f.seed, replay: f.replay, names: ['You', 'Computer'], hold: true });
    await c.region('grid', '.z-cells');
    await c.start('mk-try');
    await c.rec(0.5);
    for (const [k, move] of f.line.entries()) {
      const { from, to } = move[1];
      if (k % 2 === 0) {
        await c.click(cell(from));
        await c.rec(0.5);
        await tapAt(c, cell(to));
        c.mark('m' + k); await c.move(move);
        await c.rec(k ? 2 : 0.9);
      } else { await c.bot(move); c.mark('m' + k); await c.rec(0.7); }
    }
    await c.stop(); await c.close();
  },

  // The opening flights of a daily garden.
  async 'mk-bees'() {
    const { o, way } = await garden();
    const c = await begin(BEES, o);
    await c.region('grid', '.z-cells');
    await c.start('mk-bees');
    await c.rec(0.5);
    for (const [k, w] of way.slice(0, 6).entries()) {
      c.mark('m' + k);
      await c.click(cell(w.to));
      await c.rec(0.75);
    }
    await c.rec(1);
    await c.stop(); await c.close();
  },

  // The next day's garden, a few flights in.
  async 'mk-bees2'() {
    const g = await garden();
    const { o, way } = await garden(g.o.seed + 1);
    const c = await begin(BEES, { ...o, day: '2027-01-02', replay: flown(way, 1) });
    await c.region('grid', '.z-cells');
    await c.start('mk-bees2');
    await c.rec(0.5);
    for (const [k, w] of way.slice(1, 5).entries()) {
      c.mark('m' + k);
      await c.click(cell(w.to));
      await c.rec(0.8);
    }
    await c.rec(0.6);
    await c.stop(); await c.close();
  },

  // Brief looks at other games.
  async 'mk-hedge'() {
    const f = await best(HEDGE, { level: 'medium' }, 3, (r, i) => {
      if (i < 6 || i > 24) return -1;
      const kinds = r.log.slice(i, i + 3).map((l: any) => l.move[0]), [p, q] = r.hist[i].state.pos;
      const apart = Math.abs((p % 7) - (q % 7)) + Math.abs(Math.floor(p / 7) - Math.floor(q / 7));
      return (kinds[0] === 'fence' ? 5 : 0) + (kinds[1] === 'hop' ? 2 : 0) + (kinds[2] === 'hop' ? 2 : 0) - apart + r.hist[i].state.fences.filter(Boolean).length / 4;
    }, 20);
    const c = await begin(HEDGE, { ...f.open, hold: true }, '.garden .z-edges', '.garden .z-edges', 12);
    await c.start('mk-hedge');
    await c.rec(0.4);
    await play(c, f.r.log.slice(f.i, f.i + 3), 0.8, ([kind, at]) => (kind === 'hop' ? `[data-place="${at}"]` : `[data-line="${at}"]`));
    await c.rec(0.8);
    await c.stop(); await c.close();
  },

  async 'mk-cup'() {
    const f = await best(CUP, { level: 'medium' }, 3, (r, i) => {
      const h = r.hist.slice(i, i + 3).map((m: any) => m.state);
      if (i < 2 || h[1].last.spilled || h[2].last.spilled || h[2].last.seat !== 1) return -1;
      if (h[1].total <= h[0].total || h[2].total <= h[1].total) return -1;
      return h[2].total - Math.abs(h[0].total - 6);
    }, 20);
    const c = await begin(CUP, { ...f.open, h: 860, room: 760, hold: true, names: ['You', 'Computer'] }, '.z-hand', '.z-board > :nth-child(2)');
    await c.start('mk-cup');
    await c.rec(0.4);
    await play(c, f.r.log.slice(f.i, f.i + 2), 0.9, ([, card]) => `.z-hand [data-card="${card}"]`);
    await c.rec(1.2);
    await c.stop(); await c.close();
  },

  async 'mk-words'() {
    const s = sim(WORDS);
    let f: any = null;
    for (let seed = 1; seed <= 30 && !f; seed++) {
      const o = { seed, daily: true }, st = (await s.start(o)).state;
      const long = st.targets.find((w: string) => w.length === 7);
      const some = st.targets.filter((w: string) => w.length === 4 || w.length === 5).slice(0, 6);
      if (long && some.length === 6) f = { o, long, some };
    }
    const c = await begin(WORDS, { ...f.o, replay: f.some.map((w: string) => ({ seat: 0, move: ['guess', w] })) }, '.z-board > :nth-child(5)', '.z-board > :nth-child(2)');
    await c.start('mk-words');
    await c.rec(0.3);
    for (const ch of f.long) { c.cue('knockLight', 0.4); await c.key(ch); await c.rec(0.1); }
    await c.rec(0.25);
    c.mark('m0');
    await c.click(c.btn('Enter'));
    await c.rec(1.8);
    await c.stop(); await c.close();
  },

  // Still boards for cards and posts.
  'mk-boards': makes(['mk-yard', 'mk-b-yard', 'mk-b-bees', 'mk-b-bees2', 'mk-b-pass', 'mk-b-cup'], async () => {
    const shot = async (slug: string, name: string, o: any, a: string, b = a, pad = 12) => {
      const c = await begin(slug, o, b, a, pad);
      await c.still(name); await c.close();
    };
    const mid = await best(YARD, { level: 'medium' }, 6, lively(6));
    await shot(YARD, 'mk-yard', { ...mid.open, keepYou: true }, '.z-board > :first-child', '.z-cells', 16);
    const y = await best(YARD, { level: 'medium' }, 4, lively(4));
    await shot(YARD, 'mk-b-yard', { ...y.open, replay: y.r.log.slice(0, y.i + 1) }, '.z-cells');
    const g = await garden();
    await shot(BEES, 'mk-b-bees', { ...g.o, replay: flown(g.way, 3) }, '.z-cells');
    const g2 = await garden(g.o.seed + 1);
    await shot(BEES, 'mk-b-bees2', { ...g2.o, day: '2027-01-02', replay: flown(g2.way, 2) }, '.z-cells');
    const h = await best(HEDGE, { shared: true }, 2, (r, i) => (i > 24 ? -1 : r.hist[i].state.fences.filter(Boolean).length), 8);
    await shot(HEDGE, 'mk-b-pass', h.open, '.garden .z-edges');
    const k = await best(CUP, { level: 'medium' }, 2, (r, i) => (i > 2 && r.hist[i].state.total > 8 && r.hist[i].state.total < 16 ? 1 : -1), 5);
    await shot(CUP, 'mk-b-cup', { ...k.open, h: 820, room: 760 }, '.z-board > :nth-child(2)', '.z-hand');
  }),
};
