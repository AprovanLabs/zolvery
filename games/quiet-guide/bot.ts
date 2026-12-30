// Computer players for Quiet Guide. They reason only from their own view.
import { bestOf, deduce, type Random, type Strength, whim } from 'zolvery';
import {
  BEACONS,
  COLD,
  FOUND,
  field,
  foundIn,
  HOT,
  hintOf,
  inLine,
  LINES,
  linesOf,
  reading,
  type Search,
  type Statement,
  sense,
  type Turn,
  type View,
  WARM,
} from './rules';

export type BotMove = ['search', Turn] | ['speak', Statement] | ['vote', number];

const N = field.size;
const DIST: number[] = [];
const NEAR: number[][][] = [];
for (let a = 0; a < N; a++) {
  const rings: number[][] = [[], [], [], []];
  for (let b = 0; b < N; b++) {
    const r = reading(a, b);
    DIST.push(r);
    rings[r].push(b);
  }
  NEAR.push(rings);
}
const dist = (a: number, b: number) => DIST[a * N + b];
const IN = LINES.map((s) => field.cells.filter((c) => inLine(s, c)));

const LEVELS: Record<Strength, { noise: number; read: number; sway: number; care: number }> = {
  // noise blurs searches, read weighs evidence, sway blurs votes, care hides a guide.
  easy: { noise: 0.9, read: 0.6, sway: 1.3, care: 0.5 },
  medium: { noise: 0.4, read: 1, sway: 0.8, care: 1 },
  hard: { noise: 0.2, read: 1.3, sway: 0.5, care: 1.2 },
};
/** Below this chance, finding a beacon looks too lucky. */
const BOLD = 0.15;

interface Need {
  cells: number[];
  weight: number;
}

/** The chance that each square hides a beacon, judged from searches and lines. */
export function belief(searches: readonly Search[], lines: readonly number[]): number[] {
  const open: boolean[] = field.fill(true);
  const found: number[] = [];
  for (const x of searches) {
    open[x.cell] = false;
    if (x.reading === FOUND) {
      found.push(x.cell);
      for (const c of NEAR[x.cell][HOT]) open[c] = false;
    } else {
      for (let r = 1; r < x.reading; r++) for (const c of NEAR[x.cell][r]) open[c] = false;
    }
  }
  const left = BEACONS - found.length;
  const p: number[] = [];
  let count = 0;
  for (let c = 0; c < N; c++) {
    p.push(open[c] ? 1 : 0);
    if (open[c]) count++;
  }
  if (!left || !count) return p.fill(0);
  for (let c = 0; c < N; c++) p[c] *= left / count;

  const needs: Need[] = [];
  for (let i = 0; i < searches.length; i++) {
    const x = searches[i];
    if (x.reading !== HOT && x.reading !== WARM) continue;
    let met = false;
    for (let j = i + 1; j < searches.length; j++)
      if (searches[j].reading === FOUND && dist(x.cell, searches[j].cell) === x.reading) met = true;
    if (met) continue;
    const cells = NEAR[x.cell][x.reading].filter((c) => open[c]);
    if (cells.length) needs.push({ cells, weight: 1 });
  }
  const seen: number[] = [];
  for (const s of lines) {
    if (seen.includes(s) || found.some((f) => inLine(s, f))) continue;
    seen.push(s);
    const cells = IN[s].filter((c) => open[c]);
    if (cells.length) needs.push({ cells, weight: 0.95 });
  }

  // Squares that answer several needs at once are likelier.
  const held: boolean[] = field.fill(false);
  for (const n of needs)
    for (const c of n.cells) {
      p[c] *= 1 + 4 / n.cells.length;
      held[c] = true;
    }
  needs.sort((a, b) => b.cells.length - a.cells.length);
  for (let round = 0; round < 4; round++) {
    for (const n of needs) {
      let sum = 0;
      for (const c of n.cells) sum += p[c];
      if (sum > 0 && sum < n.weight) {
        const k = n.weight / sum;
        for (const c of n.cells) p[c] = Math.min(1, p[c] * k);
      }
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
  let hot = 0;
  let warm = 0;
  for (const o of NEAR[c][HOT]) hot += p[o];
  for (const o of NEAR[c][WARM]) warm += p[o];
  const h = Math.min(1, hot);
  const w = Math.min(1, warm) * (1 - h);
  const cold = Math.max(0, 1 - hit - h - w);
  // A search teaches most when its answers are evenly likely.
  const info = 1 - (h * h + w * w + cold * cold + hit * hit);
  const greed = slack > 4 ? 1.6 : slack > 2 ? 2.2 : 3.2;
  return hit * greed + info * (slack > 2 ? 0.55 : 0.3);
}

const linesBy = (v: View, upTo = Infinity) =>
  v.hints.filter((h) => h.at <= upTo).map((h) => h.line);

function openCells(v: View) {
  const used = field.fill(false);
  for (const x of v.searches) used[x.cell] = true;
  return field.cells.filter((c) => !used[c]);
}

const isGuide = (v: View, me: number) => v.roles[me] === 'guide';

/** The line a guide pretends to have been told. */
function cover(v: View, me: number): number {
  const given = hintOf(v.hints, me);
  if (given) return given.line;
  const others = linesBy(v);
  const found = foundIn(v.searches);
  const options: number[] = [];
  for (const b of v.beacons) for (const s of linesOf(b)) if (!options.includes(s)) options.push(s);
  return bestOf(options, (s) => {
    let score = whim(me, s, v.beacons[0], v.beacons[1]) * 1.2;
    if (others.includes(s)) score -= 1.5;
    const inside = v.beacons.filter((b) => inLine(s, b));
    for (const b of inside) {
      if (found.includes(b)) score -= 0.6;
      else if (!linesOf(b).some((o) => others.includes(o))) score += 1;
    }
    return score;
  })!;
}

/** Whether this bot shares its hint on this turn. Most share at once. */
function sharesNow(v: View, me: number) {
  const mine = v.searches.filter((x) => x.seat === me).length;
  const wait = whim(me, v.first, v.clues[me] ?? v.beacons[0], 7) < 0.25 ? 1 : 0;
  return mine >= wait;
}

function seek(v: View, me: number, strength: Strength, random: Random): Turn {
  const clue = v.clues[me]!;
  const hint = !hintOf(v.hints, me) && sharesNow(v, me) ? clue : null;
  const p = belief(v.searches, [...linesBy(v), clue]);
  const slack = v.budget - v.searches.length - (BEACONS - foundIn(v.searches).length);
  const noise = LEVELS[strength].noise;
  const cell = bestOf(openCells(v), (c) => worth(p, c, slack) + random.next() * noise)!;
  return hint === null ? { cell } : { cell, hint };
}

/** How much a search at `c` really helps, for a guide who knows the answer. */
function gain(p: number[], c: number, r: number, left: number): number {
  if (r === FOUND) return 1.1;
  let cut = 0;
  for (let k = 1; k < r; k++) for (const o of NEAR[c][k]) cut += p[o];
  cut += p[c];
  let focus = 0;
  if (r !== COLD) {
    let mass = 0;
    let n = 0;
    for (const o of NEAR[c][r])
      if (p[o] > 0) {
        mass += p[o];
        n++;
      }
    if (n) focus = Math.max(0, 1 - mass) * 0.5 + (r === HOT ? 0.35 : 0.12) * Math.min(1, 6 / n);
  }
  return (cut / left) * 1.2 + focus;
}

function guide(v: View, me: number, strength: Strength, random: Random): Turn {
  const line = cover(v, me);
  const hint = !hintOf(v.hints, me) && sharesNow(v, me) ? line : null;
  const p = belief(v.searches, [...linesBy(v), line]);
  const found = foundIn(v.searches);
  const hidden = v.beacons.filter((b) => !found.includes(b));
  const slack = v.budget - v.searches.length - hidden.length;
  // Calm early, urgent when searches run short.
  const spare = slack / hidden.length;
  const urge = Math.max(0.3, Math.min(2.5, 2.2 - spare * 0.8));
  const care = LEVELS[strength].care;
  const finds = v.searches.filter((x) => x.seat === me && x.reading === FOUND).length;
  const noise = LEVELS[strength].noise * 0.8;
  const cells = openCells(v);
  const looks = cells.map((c) => worth(p, c, slack));
  const top = Math.max(...looks);
  let best = cells[0];
  let most = -Infinity;
  cells.forEach((c, i) => {
    const r = sense(c, hidden);
    let g = gain(p, c, r, hidden.length);
    if (r === FOUND) {
      // A find out of nowhere gives the guide away.
      const odd = Math.max(0, BOLD - p[c]) / BOLD;
      if (slack <= 1) g += 2;
      else g -= care * (odd * 1.2 + finds * 0.35);
    }
    const off = top - looks[i];
    const score = looks[i] + urge * g - (off > 0.6 ? off - 0.6 : 0) + random.next() * noise;
    if (score > most) {
      most = score;
      best = c;
    }
  });
  return hint === null ? { cell: best } : { cell: best, hint: line };
}

const VALUE = [1, 0.4, 0.15, 0];

/** How much luckier each player's searches were than they looked. */
export function luck(v: View): number[] {
  const out: number[] = v.roles.map(() => 0);
  const beacons = foundIn(v.searches);
  for (let i = 0; i < v.searches.length; i++) {
    const x = v.searches[i];
    const before = v.searches.slice(0, i);
    const own = hintOf(v.hints, x.seat);
    const lines = linesBy(v, i);
    if (own) lines.push(own.line);
    const p = belief(before, lines);
    const left = BEACONS - foundIn(before).length;
    const slack = v.budget - i - left;
    let hot = 0;
    let warm = 0;
    for (const o of NEAR[x.cell][HOT]) hot += p[o];
    for (const o of NEAR[x.cell][WARM]) warm += p[o];
    const hit = Math.min(0.95, p[x.cell]);
    const h = Math.min(1 - hit, hot);
    const w = Math.min(1 - hit - h, warm);
    const expect = hit + 0.4 * h + 0.15 * w;
    let e = (VALUE[x.reading] - expect) * 1.2;
    if (x.reading === FOUND) e += Math.min(1.5, -Math.log(Math.max(0.04, hit)) * 0.45) - 0.5;
    if (x.reading === COLD && expect > 0.25) e -= 0.2;
    // An odd choice that paid off.
    const mine = worth(p, x.cell, slack);
    let top = mine;
    for (let c = 0; c < N; c++) if (p[c] > 0) top = Math.max(top, worth(p, c, slack));
    if (x.reading <= HOT) e += Math.min(0.8, (top - mine) * 0.6);
    out[x.seat] += e;
  }
  for (const h of v.hints) {
    if (!beacons.some((b) => inLine(h.line, b))) out[h.seat] += 4;
  }
  return out;
}

/** The chance that each player is the guide, in the eyes of `me`. */
export function odds(v: View, me: number, strength: Strength = 'medium'): number[] {
  const read = LEVELS[strength].read;
  const lean = luck(v).map((l) => l * read);
  v.stances.forEach((s) => {
    if (s) lean[s.target] += (s.kind === 'suspect' ? 0.5 : -0.3) * read;
  });
  const known = v.roles.map((_, i) => (i === me ? false : null));
  return deduce({ known, count: 1, lean }).odds;
}

function suspect(v: View, me: number, strength: Strength, random: Random) {
  const o = odds(v, me, strength);
  const others = v.roles.map((_, i) => i).filter((i) => i !== me);
  const sway = LEVELS[strength].sway;
  return bestOf(others, (i) => Math.log(o[i] + 0.01) + (random.next() - 0.5) * sway * 2)!;
}

export function choose(v: View, me: number, strength: Strength, random: Random): BotMove {
  const g = isGuide(v, me);
  if (v.phase === 'search')
    return ['search', g ? guide(v, me, strength, random) : seek(v, me, strength, random)];
  const target = suspect(v, me, strength, random);
  if (v.phase === 'vote') return ['vote', target];
  const said: Statement = { stance: { kind: 'suspect', target } };
  if (random.next() < 0.15) said.stance = null;
  if (!hintOf(v.hints, me)) said.hint = g ? cover(v, me) : v.clues[me];
  return ['speak', said];
}
