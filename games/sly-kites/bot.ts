// Bots weigh every hand a rival could hold against what that rival has
// claimed, then choose by expected value and mix in some bluffs.
import { bestOf, type Random, type Strength, whim } from 'zolvery';
import {
  type Answer,
  after,
  aloft,
  BLOCKS,
  CUT_AT,
  clamp,
  copiesFor,
  DIVE,
  isKite,
  judgeFor,
  KITES,
  type Kite,
  legal,
  type Play,
  strikes,
  TOP,
  type Turn,
  type View,
} from './rules';

export type BotMove =
  ['act', { act: Play['act']; target?: number }] | ['answer', Answer] | ['lose', Kite];

interface Level {
  /** How much it reads past play. */
  read: number;
  /** How often it takes a lesser move. */
  noise: number;
  /** How readily it bluffs. */
  nerve: number;
  /** Added to the value of challenging. */
  bold: number;
  /** Whether it adapts to each rival's habits. */
  adapts: boolean;
}
const LEVELS: Record<Strength, Level> = {
  easy: { read: 0, noise: 3, nerve: 1.8, bold: 2, adapts: false },
  medium: { read: 0.4, noise: 1.8, nerve: 1.5, bold: 1.2, adapts: false },
  hard: { read: 1, noise: 0.3, nerve: 1, bold: 0.3, adapts: true },
};

/** Weights the bots judge by. */
const B = {
  life: 8,
  h: 1.1,
  other: 0.5,
  lie: 0.16,
  fakeOctopus: 0.15,
  fakeTurtle: 0.35,
  peek: 1.2,
  cutCost: 0.5,
  mix: 0.3,
  bluff: 0.2,
  gap: 2,
  spread: 1.5,
  floor: 0.04,
};

const idx = (k: Kite) => KITES.indexOf(k);

/** Unseen copies of each kite from `me`'s seat. */
function unseen(v: View, me: number): number[] {
  const left = KITES.map(() => copiesFor(v.flyers.length));
  v.flyers.forEach((f, i) => {
    for (const k of f.lost) left[idx(k)]--;
    for (const k of i === me ? (f.hand ?? []) : f.seen) left[idx(k)]--;
  });
  return left.map((x) => Math.max(0, x));
}

interface Clue {
  kite: Kite;
  /** Log weight if held. */
  w: number;
}

/** What a flyer's recent play says about the kites they hold now. */
function clues(v: View, seat: number): Clue[] {
  const out: Clue[] = [];
  let fade = 1;
  const turns: Turn[] = v.now ? [...v.log, v.now] : v.log;
  for (let j = turns.length - 1; j >= 0 && fade > 0.2; j--) {
    const r = turns[j];
    const current = r === v.now;
    const kite = r.act as Kite;
    if (!current) for (const l of r.losses) if (l.seat === seat) fade *= 0.6;
    if (r.by === seat && r.judge !== null) {
      if (r.caller !== null && !r.block) {
        if (r.proved) fade *= 0.5;
        else out.push({ kite, w: -1.5 * fade });
      } else if (!current) out.push({ kite, w: 0.8 * fade });
    }
    const b = BLOCKS[kite];
    if (b && r.target === seat) {
      if (!r.block) {
        if (!current && r.caller === null)
          out.push({ kite: b, w: (kite === 'hawk' ? -1.5 : -0.7) * fade });
      } else if (r.caller !== null) {
        if (r.proved) fade *= 0.5;
        else out.push({ kite: b, w: -1.5 * fade });
      } else if (!current) out.push({ kite: b, w: fade });
    }
  }
  return out;
}

const kindsOf = (cs: Clue[]) => KITES.filter((k) => cs.some((c) => c.kite === k && c.w > 0));

/** The chance that `seat` holds each kite. */
export function belief(v: View, me: number, seat: number, read = 1): number[] {
  const f = v.flyers[seat];
  const p = [0, 0, 0, 0];
  if (!f.kites) return p;
  const left = unseen(v, me);
  const known = f.seen;
  const open = f.kites - known.length;
  const cs = read > 0 ? clues(v, seat) : [];
  const trust = kindsOf(cs).length > f.kites ? 0.6 : 1;
  let total = 0;
  const add = (hand: Kite[], w: number) => {
    if (w <= 0) return;
    let lw = 0;
    const used = [0, 0, 0, 0];
    for (const c of cs) {
      if (!hand.includes(c.kite)) continue;
      // Repeats of one claim say less each time.
      lw += (c.w * read) / (1 + used[idx(c.kite)]++ * 0.7);
    }
    w *= Math.exp(lw * trust);
    total += w;
    for (let i = 0; i < 4; i++) if (hand.includes(KITES[i])) p[i] += w;
  };
  if (open <= 0) add(known, 1);
  else if (open === 1) for (let i = 0; i < 4; i++) add([...known, KITES[i]], left[i]);
  else
    for (let i = 0; i < 4; i++)
      for (let j = i; j < 4; j++)
        add([KITES[i], KITES[j]], i === j ? (left[i] * (left[i] - 1)) / 2 : left[i] * left[j]);
  return total ? p.map((x) => x / total) : p;
}

/** How readily `seat` seems to lie, around 1. */
function shiftiness(v: View, seat: number, kite: Kite) {
  let caught = 1.2;
  let all = 4;
  for (const r of v.log) {
    if (r.caller === null) continue;
    const w = (r.block ? r.judge : r.by) === seat ? 1 : 0.35;
    all += w;
    if (!r.proved) caught += w;
  }
  const kinds = kindsOf(clues(v, seat));
  if (!kinds.includes(kite)) kinds.push(kite);
  const over = Math.max(0, kinds.length - v.flyers[seat].kites);
  return Math.max(0.6, Math.min(1.8, (caught / all / 0.3) * (1 + 0.15 * over)));
}

/** How readily `seat` challenges compared with the usual, around 1. */
function wariness(v: View, seat: number) {
  let calls = 0.5;
  let all = 2.5;
  for (const r of v.log) {
    if (r.judge === null) continue;
    const w = (r.block ? r.by : r.judge) === seat ? 1 : 0.4;
    all += w;
    if (r.caller !== null) calls += w;
  }
  return calls / all / 0.2;
}

/** The chance that the claim now waiting is true. */
export function truth(v: View, me: number, read = 1, adapts = true): number {
  const r = v.now!;
  const who = r.block ? r.judge! : r.by;
  const kite = r.block ?? (r.act as Kite);
  const prior = belief(v, me, who, read)[idx(kite)];
  if (prior <= 0) return 0;
  if (prior >= 1) return 1;
  const fake = fakery(r, !!r.block, v.flyers[who].kites === 1);
  return odds(prior, adapts ? fake * shiftiness(v, who, kite) : fake);
}

/** How tempting a claim is to fake. */
function fakery(p: Play, blocking: boolean, last: boolean) {
  if (!blocking) return B.lie;
  if (p.act === 'hawk') return last ? 1 : B.fakeTurtle;
  return B.fakeOctopus;
}

function odds(prior: number, fake: number) {
  const yes = prior * 0.8;
  return yes / (yes + (1 - prior) * fake);
}

interface Mind {
  v: View;
  me: number;
  lv: Level;
  h: number[];
  n: number;
  hand: Kite[];
  bel: number[][];
  nerve: number;
  wary: number[];
  past: Clue[];
  /** What the table believes of my hand. */
  face: number[];
  random: Random;
}

/** Worth of flying at height x. */
const worth = (x: number) => B.h * (x + (x >= CUT_AT ? 1 : 0) + (x >= TOP ? 0.5 : 0));

/** How much hurting `t` matters to another flyer. */
function share(m: Mind, t: number) {
  if (m.n <= 2) return 1;
  const f = m.v.flyers[t];
  return B.other + (f.kites === 2 ? 0.15 : 0) + f.height * 0.03;
}

/** What `s` losing a kite is worth to `who`, as a positive number. */
function lifeOf(m: Mind, s: number, who = m.me) {
  const last = m.v.flyers[s].kites === 1;
  if (s === who) return last ? B.life * 1.8 : B.life;
  return (last ? B.life * (m.n <= 2 ? 2.2 : 1.1) : B.life) * share(m, s);
}

/** What `s` winning the gust is worth to `who`, as a positive number. */
function prize(m: Mind, s: number, who = m.me) {
  const d = worth(clamp(m.h[s] + m.v.gust)) - worth(m.h[s]);
  return s === who ? d : d * share(m, s);
}

const sunk = (m: Mind, p: Play) =>
  p.act === 'hawk' ? worth(m.h[p.by]) - worth(clamp(m.h[p.by] - DIVE)) : 0;

/** Value to `who` of move p going through. */
function gain(m: Mind, p: Play, who = m.me) {
  const h2 = after(m.h, p);
  const weigh = (i: number, d: number) => (i === who ? d : -d * share(m, i));
  let g = 0;
  for (let i = 0; i < h2.length; i++) {
    const d = worth(h2[i]) - worth(m.h[i]);
    if (d && !(p.act === 'cut' && i === p.by)) g += weigh(i, d);
  }
  const t = p.target;
  if (t === null) return g;
  if (strikes(p.act)) {
    g += t === who ? -lifeOf(m, t, who) : lifeOf(m, t, who);
    if (p.act === 'cut') g -= weigh(p.by, worth(m.h[p.by]) * B.cutCost);
  }
  if (p.act === 'turtle') {
    const f = m.v.flyers[t];
    if (p.by === who) g += who !== m.me || f.seen.length < f.kites ? B.peek : 0;
    else if (t === who) g -= 0.8;
  }
  return g;
}

interface Stakes {
  allow: number;
  right: number;
  wrong: number;
}

/** What answering a claim is worth to `who`, the one who answers. */
function stakes(m: Mind, p: Play, who: number, blocker: number | null): Stakes {
  const g = gain(m, p, who);
  const cost = sunk(m, p);
  if (blocker === null) {
    const survives = m.v.flyers[who].kites > 1;
    return {
      allow: g,
      right: lifeOf(m, p.by, who) + prize(m, who, who),
      wrong: -lifeOf(m, who, who) - prize(m, p.by, who) + (survives ? g : 0),
    };
  }
  return {
    allow: -cost,
    right:
      lifeOf(m, blocker, who) + prize(m, who, who) + (m.v.flyers[blocker].kites > 1 ? g : -cost),
    wrong: -cost - lifeOf(m, who, who) - prize(m, blocker, who),
  };
}

const edge = (s: Stakes, p: number) => (1 - p) * s.right + p * s.wrong;

/** How likely `judge` is to challenge my claim of `kite`. */
function risk(m: Mind, judge: number, kite: Kite, p: Play, blocking = false) {
  const v = m.v;
  const i = idx(kite);
  let left = copiesFor(v.flyers.length);
  for (const f of v.flyers) for (const k of f.lost) if (k === kite) left--;
  if (left <= 0) return 1;
  const s = stakes(m, p, judge, blocking ? m.me : null);
  const fake = fakery(p, blocking, m.hand.length === 1);
  const chance = (prior: number) => {
    if (prior <= 0) return 1;
    return 1 / (1 + Math.exp((s.allow - edge(s, odds(prior, fake))) / B.spread));
  };
  // A judge who holds the same kite doubts me more.
  const theirs = m.bel[judge][i];
  const face = m.face[i];
  const doubted = left <= 1 ? 0 : face * (left <= 2 ? 0.55 : 0.75);
  const r = (1 - theirs) * chance(Math.min(0.95, face * 1.1)) + theirs * chance(doubted);
  return Math.max(0.01, Math.min(1, (B.floor + (1 - B.floor) * r) * m.wary[judge]));
}

function pick<X>(items: X[], score: (x: X) => number, temp: number, random: Random): X {
  if (temp <= 0 || items.length === 1) return bestOf(items, score, random)!;
  const s = items.map(score);
  const top = Math.max(...s);
  const w = s.map((x) => Math.exp((x - top) / temp));
  let r = random.next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) {
    r -= w[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function mind(v: View, me: number, strength: Strength, random: Random): Mind {
  const lv = LEVELS[strength] ?? LEVELS.medium;
  const open = { ...v, flyers: v.flyers.map((f) => ({ ...f, hand: null, seen: [] })) };
  return {
    v,
    me,
    lv,
    h: v.flyers.map((f) => f.height),
    n: aloft(v).length,
    hand: v.flyers[me].hand ?? [],
    bel: v.flyers.map((_, i) => (i === me ? [0, 0, 0, 0] : belief(v, me, i, lv.read))),
    nerve: lv.nerve * (0.7 + 0.6 * whim(v.salt, me, 1)),
    wary: v.flyers.map((_, i) => (lv.adapts ? wariness(v, i) : 1)),
    past: clues(v, me),
    face: belief(open, -1, me, lv.read),
    random,
  };
}

const lies = (m: Mind, p: Play) => isKite(p.act) && !m.hand.includes(p.act);

function value(m: Mind, p: Play) {
  const g = gain(m, p);
  if (!isKite(p.act)) return g;
  const { v, me } = m;
  const k = p.act;
  const judge = judgeFor(v, me, p.target);
  const c = risk(m, judge, k, p);
  let through = g;
  const b = BLOCKS[k];
  if (b) {
    const pb = m.bel[judge][idx(b)];
    const last = v.flyers[judge].kites === 1;
    const real = pb * 0.9;
    const blocked = real + (1 - pb) * (k === 'hawk' ? (last ? 0.7 : 0.3) : 0.2);
    const s = stakes(m, p, me, judge);
    through = (1 - blocked) * g + blocked * Math.max(s.allow, edge(s, real / blocked));
  }
  const called = m.hand.includes(k)
    ? (v.flyers[judge].kites > 1 ? g : -sunk(m, p)) + lifeOf(m, judge) + prize(m, me)
    : -lifeOf(m, me) - prize(m, judge);
  return (1 - c) * through + c * called;
}

function chooseAct(m: Mind, honest: boolean): Play {
  const moves = legal(m.v, m.me);
  // A cut that ends the game is a sure win.
  const sure = moves.find((p) => p.act === 'cut' && m.n === 2 && m.v.flyers[p.target!].kites === 1);
  if (sure) return sure;
  const temp = B.mix + m.lv.noise;
  const scored = moves.map((p) => ({ p, e: value(m, p) }));
  type Scored = (typeof scored)[number];
  const fair = scored.filter((o) => !lies(m, o.p));
  const fakes = scored.filter((o) => lies(m, o.p));
  const top = (xs: Scored[]) => Math.max(...xs.map((o) => o.e));
  const take = (xs: Scored[]) => pick(xs, (o) => o.e, temp, m.random).p;
  if (honest || !fakes.length) return take(fair);
  const best = top(fakes);
  const gap = best - top(fair);
  // Bluff now and then even when honesty looks a little better, so that
  // true claims draw challenges too.
  const rate =
    gap > 0 ? B.bluff + (1 - B.bluff) * Math.min(1, gap / 3) : B.bluff * Math.exp(gap / B.gap);
  if (m.random.next() < rate * m.nerve)
    return take(fakes.filter((o) => o.e > best - 1.5 - m.lv.noise));
  return take(fair);
}

function chooseAnswer(m: Mind, honest: boolean): Answer {
  const { v, me } = m;
  const r = v.now!;
  const p = truth(v, me, m.lv.read, m.lv.adapts);
  if (p === 0 && m.lv.adapts) return 'challenge';
  const bold = m.lv.bold + (whim(v.salt, me, 2) - 0.5) * 1.2;
  const s = stakes(m, r, me, r.block ? r.judge : null);
  const opts: [Answer, number][] = [
    ['allow', s.allow],
    ['challenge', edge(s, p) + bold],
  ];
  const b = r.block ? undefined : BLOCKS[r.act as Kite];
  const real = !!b && m.hand.includes(b);
  if (b && (real || !honest)) {
    const saved = sunk(m, r) * share(m, r.by);
    const c = risk(m, r.by, b, r, true);
    const called = real ? saved + lifeOf(m, r.by) + prize(m, me) : s.wrong;
    const shy = real ? 0 : (1 - m.nerve) * 1.5 + (r.act === 'octopus' ? 1 : 0);
    opts.push(['block', (1 - c) * saved + c * called - shy]);
  }
  return pick(opts, (o) => o[1], B.mix + m.lv.noise, m.random)[0];
}

const KEEP: Record<Kite, number> = { crane: 2.2, octopus: 2.2, hawk: 2, turtle: 2.4 };

function chooseLoss(m: Mind): Kite {
  const keep = (k: Kite) => {
    let x = KEEP[k];
    // Keep up the story told so far.
    for (const c of m.past) if (c.kite === k && c.w > 0) x += 0.5;
    return x;
  };
  return pick(m.hand, keep, 0.4 + m.lv.noise, m.random);
}

/** The bot's move. `honest` keeps it from bluffing, for tests. */
export function choose(
  v: View,
  me: number,
  strength: Strength,
  random: Random,
  honest = false,
): BotMove {
  const m = mind(v, me, strength, random);
  if (v.phase === 'act') {
    const p = chooseAct(m, honest);
    return ['act', p.target === null ? { act: p.act } : { act: p.act, target: p.target }];
  }
  if (v.phase === 'lose') return ['lose', chooseLoss(m)];
  return ['answer', chooseAnswer(m, honest)];
}
