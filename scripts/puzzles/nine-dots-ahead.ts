// Lays out courses for Nine Dots Ahead and keeps those whose length and
// difficulty for a short-sighted driver suit the level.
import type { Random, Strength } from 'zolvery';
import {
  colOf,
  H,
  isFinish,
  mirror,
  reach,
  rowOf,
  type Spot,
  search,
  spotAfter,
  W,
  writeCourse,
} from '../../games/nine-dots-ahead/course';
import { fill } from './bank';

type Pt = [r: number, c: number];

/** Paints a road `half` dots to each side of a line through `pts`. */
function sweep(m: string[], pts: Pt[], half: number) {
  for (let k = 1; k < pts.length; k++) {
    const [r0, c0] = pts[k - 1];
    const [r1, c1] = pts[k];
    const len = (r1 - r0) ** 2 + (c1 - c0) ** 2 || 1;
    for (let i = 0; i < W * H; i++) {
      const r = rowOf(i);
      const c = colOf(i);
      const t = Math.max(0, Math.min(1, ((r - r0) * (r1 - r0) + (c - c0) * (c1 - c0)) / len));
      const d = Math.hypot(r - r0 - t * (r1 - r0), c - c0 - t * (c1 - c0));
      if (d <= half) m[i] = '.';
    }
  }
}

const between = (r: Random, lo: number, hi: number) => lo + r.next() * (hi - lo);
const halfFor = (r: Random, level: Strength) =>
  level === 'easy'
    ? between(r, 1.9, 2.4)
    : level === 'medium'
      ? between(r, 1.5, 2)
      : between(r, 1.45, 1.75);
const startAt = (c: number) => (H - 1) * W + Math.round(c);

/** A road that winds up the board, with bends of every slant. */
function zigzag(r: Random, level: Strength) {
  const m = Array<string>(W * H).fill('#');
  const half = halfFor(r, level);
  const bends = level === 'easy' && r.next() < 0.3 ? 1 : level !== 'easy' && r.next() < 0.4 ? 3 : 2;
  const side = (right: number) => {
    const x = half - 0.6 + r.next() * (level === 'easy' ? 2.5 : 1.8);
    return right ? W - 1 - x : x;
  };
  let right = r.int(0, 1);
  let c = side(right);
  const start = startAt(c);
  const pts: Pt[] = [[H + 1, c]];
  const span = bends === 3 ? between(r, 4.6, 5.4) : between(r, 5.6, 7.5);
  let y = bends === 1 ? between(r, 5, 10) : between(r, span * (bends - 1) + 2, 12.5);
  for (let k = 0; k < bends; k++) {
    right = 1 - right;
    // Now and then a bend stops partway across.
    const nc = k === 1 && bends === 3 ? between(r, 4, 6) : side(right);
    const rise = between(r, 0, bends === 1 ? 4 : bends === 2 ? 2.5 : 1);
    const hold = between(r, 0, 2);
    pts.push([y, c], [y, c + (right ? hold : -hold)], [y - rise, nc]);
    c = nc;
    y -= span;
  }
  pts.push([-2, c]);
  sweep(m, pts, half);
  return { map: m.join(''), start };
}

/** Whether every wall between stretches of road is at least two dots thick. */
function solid(map: string) {
  for (let c = 0; c < W; c++) {
    let col = '';
    for (let r = 0; r < H; r++) col += map[r * W + c];
    if (col.includes('.#.')) return false;
  }
  for (let r = 0; r < H; r++) if (map.slice(r * W, r * W + W).includes('.#.')) return false;
  return true;
}

function carve(r: Random, level: Strength): { map: string; start: number } | null {
  const made = zigzag(r, level);
  return solid(made.map) ? made : null;
}

/** Distance along the road to the finish. */
function far(map: string): number[] {
  const d = Array<number>(W * H).fill(99);
  const q: number[] = [];
  for (let i = 0; i < W; i++)
    if (map[i] === '.') {
      d[i] = 0;
      q.push(i);
    }
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (const [a, b] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const y = rowOf(i) + a;
      const x = colOf(i) + b;
      const j = y * W + x;
      if (y < 0 || y >= H || x < 0 || x >= W || map[j] !== '.' || d[j] < 99) continue;
      d[j] = d[i] + 1;
      q.push(j);
    }
  }
  return d;
}

const go = (s: Spot, to: number): Spot => ({
  at: to,
  dr: rowOf(to) - rowOf(s.at),
  dc: colOf(to) - colOf(s.at),
});

/** Moves a driver needs who looks `depth` moves ahead for the way closest to the finish. */
function drive(map: string, start: number, d: number[], depth: number): number {
  const value = (s: Spot, left: number): number => {
    if (isFinish(s.at)) return -100 - left * 10;
    const open = reach(map, s);
    if (!open.length) return 1000;
    if (!left) return d[s.at];
    let best = 1000;
    for (const to of open) best = Math.min(best, value(go(s, to), left - 1));
    return best;
  };
  let s: Spot = { at: start, dr: 0, dc: 0 };
  for (let n = 1; n <= 25; n++) {
    let pick = -1;
    let best = 1000;
    for (const to of reach(map, s)) {
      const v = value(go(s, to), depth - 1);
      if (v < best) {
        best = v;
        pick = to;
      }
    }
    if (pick < 0) return 99;
    if (isFinish(pick)) return n;
    s = go(s, pick);
  }
  return 99;
}

/** How often the run slows down. */
function brakes(start: number, run: number[]): number {
  let n = 0;
  let last = 0;
  for (let k = 1; k < run.length; k++) {
    const s = spotAfter(start, run.slice(0, k));
    const v = Math.abs(s.dr) + Math.abs(s.dc);
    if (v < last) n++;
    last = v;
  }
  return n;
}

/** How many moves of the run cover three dots or more. */
const fast = (start: number, run: number[]) =>
  run.filter((to, k) => {
    const was = k ? run[k - 1] : start;
    return Math.max(Math.abs(rowOf(to) - rowOf(was)), Math.abs(colOf(to) - colOf(was))) >= 3;
  }).length;

const PAR: Record<Strength, [number, number]> = {
  easy: [6, 8],
  medium: [8, 10],
  hard: [10, 13],
};

await fill('nine-dots-ahead', {
  same: (p) => [p, mirror(p)].map((t) => t.split(' ').slice(0, 2).join(' ')).sort()[0],
  make(level, r) {
    const made = carve(r, level);
    if (!made) return null;
    const { map, start } = made;
    const { run, ways } = search(map, { at: start, dr: 0, dc: 0 });
    if (!run) return null;
    const par = run.length;
    const [lo, hi] = PAR[level];
    if (par < lo || par > hi) return null;
    // Keep the best run heading up the board.
    const dips = run.some((to, k) => k > 0 && rowOf(to) > rowOf(run[k - 1]));
    if (dips && level !== 'hard') return null;
    if (fast(start, run) < 2) return null;
    const d = far(map);
    const slow = brakes(start, run);
    if (level === 'easy') {
      if (ways < 6 || drive(map, start, d, 2) > par + 1) return null;
    } else {
      if (slow < 1) return null;
      if (ways > (level === 'medium' ? 120 : 30)) return null;
      if (drive(map, start, d, 1) <= par) return null;
      const near = drive(map, start, d, 2);
      if (level === 'medium' ? near > par + 4 : near <= par + 1) return null;
    }
    return writeCourse(map, start, run);
  },
});
