// Computer players for Crossed Beacons. They reason only from their own view.
import { bestOf, deduce, type Random, type Strength, suspectCount, whim } from 'zolvery';
import {
  BEACONS,
  CHECK,
  canFake,
  caught,
  FAR,
  FOUND,
  field,
  foundIn,
  MID,
  MISSES,
  NEAR,
  type Reading,
  reading,
  type Search,
  type Statement,
  sense,
  type Turn,
  truths,
  type View,
} from './rules';

export type BotMove = ['search', Turn] | ['speak', Statement] | ['vote', number];

const N = field.size;
const DIST: number[] = [];
const NEARBY: number[][][] = [];
for (let a = 0; a < N; a++) {
  const rings: number[][] = [[], [], [], []];
  for (let b = 0; b < N; b++) {
    const r = reading(a, b);
    DIST.push(r);
    rings[r].push(b);
  }
  NEARBY.push(rings);
}
const dist = (a: number, b: number) => DIST[a * N + b];

const LEVELS: Record<
  Strength,
  { noise: number; read: number; sway: number; care: number; tries: number }
> = {
  // noise blurs searches, read weighs evidence, sway blurs votes, care hides a jammer.
  easy: { noise: 0.9, read: 0.6, sway: 1.2, care: 0.6, tries: 3 },
  medium: { noise: 0.4, read: 1, sway: 0.7, care: 1, tries: 5 },
  hard: { noise: 0.2, read: 1.3, sway: 0.4, care: 1.2, tries: 7 },
};
/** Weights for searching, suspecting, and faking. */
const TUNE = {
  doubt: 0.15,
  post: 0.2,
  greed: 2.2,
  credit: 0.3,
  waste: 0.2,
  follow: 0.1,
  hide: 0.5,
  lure: 0.3,
  base: 0.2,
  again: 1.5,
  late: 0.3,
  clash: 3,
  herd: 0.3,
  mass: 3,
  hits: 1,
  odd: 0.5,
};

interface Miss {
  seat: number;
  cell: number;
  r: number;
  /** A beacon found later is closer than this said. */
  broken: boolean;
  /** Still needs a hidden beacon at exactly `r`. */
  open: boolean;
}

interface Board {
  misses: Miss[];
  /** Squares where no beacon can hide, whatever anyone said. */
  shut: boolean[];
  left: number;
}

function survey(searches: readonly Search[]): Board {
  const shut: boolean[] = field.fill(false);
  const misses: Miss[] = [];
  const later: number[] = [];
  for (let i = searches.length - 1; i >= 0; i--) {
    const x = searches[i];
    shut[x.cell] = true;
    if (x.reading === FOUND) {
      later.push(x.cell);
      for (const c of NEARBY[x.cell][NEAR]) shut[c] = true;
      continue;
    }
    let lim = FAR + 1;
    for (const f of later) lim = Math.min(lim, dist(x.cell, f));
    misses.push({
      seat: x.seat,
      cell: x.cell,
      r: x.reading,
      broken: lim < x.reading,
      open: x.reading < FAR && lim > x.reading,
    });
  }
  misses.reverse();
  return { misses, shut, left: BEACONS - later.length };
}

interface Fit {
  open: boolean[];
  needs: number[][];
  /** How badly the trusted readings disagree. */
  clash: number;
}

/** Where beacons can be if everyone but `liar` told the truth. */
function fit(b: Board, liar: number): Fit {
  const open = b.shut.map((s) => !s);
  let clash = 0;
  for (const m of b.misses) {
    if (m.seat === liar) continue;
    if (m.broken) clash += 2;
    for (let r = 1; r < m.r; r++) for (const c of NEARBY[m.cell][r]) open[c] = false;
  }
  const needs: number[][] = [];
  for (const m of b.misses) {
    if (m.seat === liar || !m.open) continue;
    const cells: number[] = [];
    for (const c of NEARBY[m.cell][m.r]) if (open[c]) cells.push(c);
    if (!cells.length || !b.left) clash += 1;
    else needs.push(cells);
  }
  needs.sort((x, y) => x.length - y.length);
  // Needs that share no square each take a beacon of their own.
  const taken: boolean[] = field.fill(false);
  let apart = 0;
  for (const cells of needs) {
    let free = true;
    for (const c of cells)
      if (taken[c]) {
        free = false;
        break;
      }
    if (!free) continue;
    apart++;
    for (const c of cells) taken[c] = true;
  }
  if (apart > b.left) clash += 0.7 * (apart - b.left);
  return { open, needs, clash };
}

/** The chance that each square hides a beacon. */
function spread(f: Fit, left: number, rounds = 3): number[] {
  const p: number[] = [];
  let count = 0;
  for (let c = 0; c < N; c++) {
    p.push(f.open[c] ? 1 : 0);
    if (f.open[c]) count++;
  }
  if (!left || !count) return p.fill(0);
  for (let c = 0; c < N; c++) p[c] *= left / count;
  const held: boolean[] = field.fill(false);
  for (const cells of f.needs)
    for (const c of cells) {
      p[c] *= 1 + 4 / cells.length;
      held[c] = true;
    }
  for (let k = 0; k < rounds; k++) {
    for (let i = f.needs.length - 1; i >= 0; i--) {
      const cells = f.needs[i];
      let sum = 0;
      for (const c of cells) sum += p[c];
      if (sum > 0 && sum < 1) for (const c of cells) p[c] = Math.min(1, p[c] / sum);
    }
    let inside = 0;
    let outside = 0;
    for (let c = 0; c < N; c++) {
      if (held[c]) inside += p[c];
      else outside += p[c];
    }
    const room = Math.max(0.05 * left, left - inside);
    if (outside > 0) for (let c = 0; c < N; c++) if (!held[c]) p[c] *= room / outside;
    if (inside > left) for (let c = 0; c < N; c++) if (held[c]) p[c] *= left / inside;
  }
  return p;
}

/** How promising a search looks to someone holding belief `p`. */
function worth(p: number[], c: number, slack: number): number {
  const hit = p[c];
  if (slack <= 0) return hit * 4;
  let near = 0;
  let mid = 0;
  for (const o of NEARBY[c][NEAR]) near += p[o];
  for (const o of NEARBY[c][MID]) mid += p[o];
  const h = Math.min(1, near);
  const w = Math.min(1, mid) * (1 - h);
  const cold = Math.max(0, 1 - hit - h - w);
  const info = 1 - (h * h + w * w + cold * cold + hit * hit);
  const greed = TUNE.greed * (slack > 5 ? 0.75 : slack > 2 ? 1 : 1.5);
  return hit * greed + info * (slack > 2 ? 0.55 : 0.3);
}

function openCells(v: View) {
  const used = field.fill(false);
  for (const x of v.searches) used[x.cell] = true;
  return field.cells.filter((c) => !used[c]);
}

const slackOf = (v: View) => v.budget - v.searches.length - (BEACONS - foundIn(v.searches).length);

/** Softer signs: readings that led nowhere, and searches in squares already ruled out. */
function habits(v: View, b: Board): number[] {
  const out: number[] = v.roles.map(() => 0);
  const s = v.searches;
  for (let i = 0; i < s.length; i++) {
    const x = s[i];
    if (x.reading === FOUND) {
      out[x.seat] -= TUNE.credit;
      continue;
    }
    let wasted = false;
    for (let j = 0; j < i && !wasted; j++) {
      const y = s[j];
      const far = dist(x.cell, y.cell);
      if (y.reading === FOUND ? far <= 1 : far < y.reading && y.seat !== x.seat) wasted = true;
    }
    if (wasted) out[x.seat] += TUNE.waste;
    if (x.reading === NEAR) {
      let followed = 0;
      let hit = false;
      for (let j = i + 1; j < s.length; j++)
        if (dist(x.cell, s[j].cell) === 1) {
          if (s[j].reading === FOUND) hit = true;
          else if (s[j].seat !== x.seat) followed++;
        }
      if (!hit) out[x.seat] += TUNE.follow * Math.min(4, followed);
    }
  }
  for (const m of b.misses) if (m.broken) out[m.seat] += 1;
  return out;
}

interface Read {
  odds: number[];
  fits: (Fit | null)[];
  board: Board;
}

function analyze(v: View, me: number, strength: Strength): Read {
  const board = survey(v.searches);
  const { read } = LEVELS[strength];
  if (caught(v) !== null)
    return { odds: v.roles.map((r) => (r === 'jammer' ? 1 : 0)), fits: [], board };
  const soft = habits(v, board);
  const fits = v.roles.map((r, i) => (i === me || r === 'seeker' ? null : fit(board, i)));
  let least = Infinity;
  for (const f of fits) if (f) least = Math.min(least, f.clash);
  const lean = fits.map((f, i) => (f ? (-(f.clash - least) * TUNE.clash + soft[i]) * read : 0));
  v.stances.forEach((s, i) => {
    if (!s || i === me) return;
    lean[s.target] += (s.kind === 'suspect' ? TUNE.herd : -0.3) * read;
  });
  const known = fits.map((f) => (f ? null : false));
  return { odds: deduce({ known, count: 1, lean }).odds, fits, board };
}

/** The chance that each player is the jammer, in the eyes of `me`. */
export const odds = (v: View, me: number, strength: Strength = 'medium') =>
  analyze(v, me, strength).odds;

/** Where `me` thinks the beacons are, discounting likely liars. */
export function belief(v: View, me: number, strength: Strength = 'medium'): number[] {
  const { odds: o, fits, board } = analyze(v, me, strength);
  const all = fit(board, -1);
  if (!fits.length) return spread(all, board.left);
  const p: number[] = field.fill(0);
  // Most readings are true, so trust them all while they agree.
  const doubt = v.votes.length ? TUNE.post : TUNE.doubt;
  const trust = all.clash === 0 ? 1 - doubt : 0;
  const add = (q: number[], w: number) => {
    for (let c = 0; c < N; c++) p[c] += q[c] * w;
  };
  if (trust > 0) add(spread(all, board.left), trust);
  fits.forEach((f, i) => {
    if (f && o[i] > 0.04) add(spread(f, board.left, 2), o[i] * (1 - trust));
  });
  return p;
}

function seek(v: View, me: number, strength: Strength, random: Random): Turn {
  const p = belief(v, me, strength);
  const slack = slackOf(v);
  const noise = LEVELS[strength].noise;
  return { cell: bestOf(openCells(v), (c) => worth(p, c, slack) + random.next() * noise)! };
}

/** How close the table is to the hidden beacons under belief `q`. */
function danger(q: number[], hidden: number[], cells: number[], skip: number) {
  let sum = 0;
  for (const b of hidden) sum += q[b];
  // Would the next few searches land on a beacon?
  let hits = 0;
  const top: number[] = [];
  for (const c of cells) {
    if (c === skip || q[c] <= 0) continue;
    let k = top.length;
    while (k > 0 && q[top[k - 1]] < q[c]) k--;
    if (k < 3) {
      top.splice(k, 0, c);
      if (top.length > 3) top.pop();
    }
  }
  for (const c of top) if (hidden.includes(c)) hits++;
  return sum * TUNE.mass + hits * TUNE.hits;
}

function jam(v: View, me: number, strength: Strength, random: Random): Turn {
  const { care, tries, noise } = LEVELS[strength];
  const found = foundIn(v.searches);
  const hidden = v.beacons.filter((b) => !found.includes(b));
  const slack = slackOf(v);
  const board = survey(v.searches);
  const now = fit(board, -1);
  const p = spread(now, board.left);
  const all = openCells(v);
  const early = v.searches.length < CHECK;
  const fakes = canFake(v, me);
  const cells = all.filter((c) => !v.beacons.includes(c));
  if (!cells.length) return { cell: all[0] };
  const looks = cells.map((c) => worth(p, c, slack) + random.next() * noise);
  const order = cells.map((_, i) => i).sort((a, b) => looks[b] - looks[a]);
  const top = looks[order[0]];
  const after = v.budget - v.searches.length - 1;
  const picks = order.slice(0, 2);
  for (let k = 0; k < tries; k++) picks.push(order[random.int(0, order.length - 1)]);
  let told = 0;
  if (early) {
    const real = truths(v.searches, v.beacons);
    v.searches.forEach((x, i) => {
      if (x.reading !== real[i]) told++;
    });
  }
  const wary = early ? care : care * TUNE.late;

  let best: Turn = { cell: cells[order[0]] };
  let most = -Infinity;
  for (const i of picks) {
    const c = cells[i];
    const truth = sense(c, hidden);
    const odd = early ? Math.max(0, top - looks[i] - 0.5) : 0;
    for (const r of MISSES) {
      const lie = r !== truth;
      if (lie && (!fakes || after < hidden.length)) continue;
      const next = survey([...v.searches, { seat: me, cell: c, reading: r as Reading }]);
      const f = fit(next, -1);
      if (lie && f.clash > now.clash) continue;
      const q = spread(f, next.left, 2);
      let score = -danger(q, hidden, all, c) - odd * TUNE.odd;
      if (lie) {
        let risk = 0;
        for (const b of hidden) if (dist(c, b) < r) risk += TUNE.hide + q[b] * 2;
        if (r < truth) risk += TUNE.lure;
        if (early) risk += TUNE.base + told * TUNE.again;
        score -= risk * wary;
      }
      score += random.next() * 0.2;
      if (score > most) {
        most = score;
        best = lie ? { cell: c, fake: r } : { cell: c };
      }
    }
  }
  return best;
}

function suspect(v: View, me: number, strength: Strength) {
  const o = odds(v, me, strength);
  const others = v.roles.map((_, i) => i).filter((i) => i !== me);
  const sway = LEVELS[strength].sway;
  const lean = (i: number) =>
    Math.log(o[i] + 0.01) + (whim(me, i, v.first, v.searches[0]?.cell ?? 0) - 0.5) * sway * 2;
  if (v.roles[me] === 'jammer') {
    // Join whoever else is already under suspicion.
    return bestOf(others, (i) => lean(i) + suspectCount(v.stances, i) * 1.5)!;
  }
  return bestOf(others, lean)!;
}

export function choose(v: View, me: number, strength: Strength, random: Random): BotMove {
  if (v.phase === 'search')
    return [
      'search',
      v.roles[me] === 'jammer' ? jam(v, me, strength, random) : seek(v, me, strength, random),
    ];
  const target = suspect(v, me, strength);
  if (v.phase === 'vote') return ['vote', target];
  return ['speak', random.next() < 0.15 ? {} : { stance: { kind: 'suspect', target } }];
}
