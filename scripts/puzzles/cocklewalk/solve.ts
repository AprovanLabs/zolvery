// Finds good walks over a sandbar, and the walks of simpler players to compare them with.
import { type Random, routes } from 'zolvery';
import {
  ahead,
  EVERY,
  g,
  NEAR,
  type Sandbar,
  stepsLeft,
  TOP,
  walk,
} from '../../../games/cocklewalk/sandbar';

export interface Found {
  score: number;
  path: number[];
}

const LAST = TOP * EVERY;

/** A sandbar prepared for searching, with one bit per shell gathered. */
function prepare(bar: Sandbar) {
  const bit = g.fill(0);
  const worth: number[] = [];
  for (const i of g.cells)
    if (bar.shells[i]) {
      bit[i] = 1 << worth.length;
      worth.push(bar.shells[i]);
    }
  const richest = worth.map((_, b) => b).sort((a, b) => worth[b] - worth[a]);
  // After `t` steps: where one may go, and what can still be reached from each cell.
  const open = Array.from({ length: LAST + 1 }, (_, t) =>
    g.cells.map((i) => NEAR[i].filter((j) => stepsLeft(bar.heights[j], t) > 0)),
  );
  const reach = open.map((_, t) =>
    g.cells.map((i) => {
      const r = routes(g, i, { open: (j) => stepsLeft(bar.heights[j], t) > 0 });
      let mask = 0;
      let left = 0;
      for (const j of r.reached) {
        const life = stepsLeft(bar.heights[j], t);
        if (life < r.steps[j]) continue;
        mask |= bit[j];
        left = Math.max(left, life);
      }
      return { mask, left };
    }),
  );
  const gain = (i: number, got: number) => (got & bit[i] ? 0 : bar.shells[i]);
  /** The most that could still be gathered. */
  const bound = (i: number, got: number, t: number) => {
    const { mask, left } = reach[t][i];
    const rest = mask & ~got;
    let n = left;
    let sum = 0;
    for (const b of richest) {
      if (!n) break;
      if (rest & (1 << b)) {
        sum += worth[b];
        n--;
      }
    }
    return sum;
  };
  return { bit, open, gain, bound };
}

interface Line {
  at: number;
  got: number;
  score: number;
  rank: number;
  prev: Line | null;
}

function trace(l: Line): Found {
  const path: number[] = [];
  for (let x: Line | null = l; x; x = x.prev) path.push(x.at);
  return { score: l.score, path: path.reverse() };
}

/** The best walk a beam search finds, keeping the `width` most promising lines at each step. */
export function beam(bar: Sandbar, width: number): Found {
  const { bit, open, gain, bound } = prepare(bar);
  const line = (at: number, prev: Line | null, t: number): Line => {
    const had = prev?.got ?? 0;
    const got = had | bit[at];
    const score = (prev?.score ?? 0) + gain(at, had);
    return { at, got, score, rank: score + 0.6 * bound(at, got, t), prev };
  };
  let lines = g.cells.map((i) => line(i, null, 0));
  let best = lines[0];
  for (let t = 0; lines.length; t++) {
    for (const l of lines) if (l.score > best.score) best = l;
    const next = new Map<number, Line>();
    for (const l of lines)
      for (const j of open[t][l.at]) {
        const key = (l.got | bit[j]) * 64 + j;
        if (!next.has(key)) next.set(key, line(j, l, t + 1));
      }
    lines = [...next.values()].sort((a, b) => b.rank - a.rank).slice(0, width);
  }
  return trace(best);
}

/**
 * The best walk there is, or null when proving it takes more than `limit`
 * positions. `from` limits where it may start.
 */
export function bestWalk(
  bar: Sandbar,
  { limit = 300_000, from = g.cells }: { limit?: number; from?: readonly number[] } = {},
): Found | null {
  const { bit, open, gain, bound } = prepare(bar);
  const seed = beam(bar, 24);
  let best: Found = from.includes(seed.path[0]) ? seed : { score: -1, path: [] };
  const seen = new Set<number>();
  const cur: number[] = [];
  let nodes = 0;
  const go = (at: number, got: number, score: number, t: number) => {
    if (score > best.score) best = { score, path: cur.slice() };
    const key = (got * 64 + at) * 32 + t;
    if (seen.has(key)) return;
    seen.add(key);
    if (++nodes > limit || score + bound(at, got, t) <= best.score) return;
    const opts = open[t][at]
      .slice()
      .sort((a, b) => gain(b, got) - gain(a, got) || bar.heights[a] - bar.heights[b]);
    for (const j of opts) {
      if (nodes > limit) return;
      cur.push(j);
      go(j, got | bit[j], score + gain(j, got), t + 1);
      cur.pop();
    }
  };
  for (const i of from) {
    cur.push(i);
    go(i, bit[i], bar.shells[i], 0);
    cur.pop();
  }
  return nodes > limit ? null : best;
}

/** The average score of aimless walks. */
export function wander(bar: Sandbar, random: Random, n = 30): number {
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const path = [random.int(0, g.size - 1)];
    for (let o = ahead(bar, path); o.length; o = ahead(bar, path)) path.push(random.pick(o));
    sum += walk(bar, path).score;
  }
  return sum / n;
}

/** From `start`, always walks to the shell that pays best for the steps it takes. */
export function seek(bar: Sandbar, start: number): Found {
  const path = [start];
  for (;;) {
    const w = walk(bar, path);
    const life = (j: number) => stepsLeft(bar.heights[j], w.taken);
    const r = routes(g, w.at, { open: (j) => life(j) > 0 });
    let goal: number[] | null = null;
    let top = 0;
    for (const j of r.reached) {
      const rate = w.left[j] / r.steps[j];
      if (rate <= top) continue;
      const way = r.path(j)!.reverse().slice(1);
      if (way.some((c, k) => life(c) < k + 1)) continue;
      top = rate;
      goal = way;
    }
    if (!goal) return { score: w.score, path };
    path.push(...goal);
  }
}
