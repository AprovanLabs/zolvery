// Seeded generation of layouts: tables, courses, tracks, and boards. Every
// function draws only from the `Random` it is given and uses exactly rounded
// arithmetic, so one seed gives the same layout on every device.
import type { Random } from '../api';
import { flood } from './flood';
import type { Point, Post, Wall } from './physics';

/** An area as [left, top, right, bottom]. */
export type Bounds = readonly [left: number, top: number, right: number, bottom: number];

export interface GenerateOptions<T> {
  /** Makes one candidate. Return null to skip this try. */
  make(random: Random, attempt: number): T | null;
  /** Whether a candidate can be played. Without it every candidate can. */
  playable?(made: T): boolean;
  /** How good a playable candidate is. With it the best of all tries wins. */
  score?(made: T): number;
  /** Stops trying once a score reaches this. */
  enough?: number;
  /** Most candidates to make. Defaults to 20. */
  tries?: number;
  /** A known good result for when no candidate is playable. */
  fallback: T | (() => T);
}

/**
 * Makes candidates until one is playable, or picks the best scored of them.
 * Call it in `setup` and keep the result in state.
 */
export function generate<T>(random: Random, o: GenerateOptions<T>): T {
  const tries = o.tries ?? 20;
  let best: T | null = null;
  let top = -Infinity;
  for (let i = 0; i < tries; i++) {
    const made = o.make(random, i);
    if (made === null || (o.playable && !o.playable(made))) continue;
    if (!o.score) return made;
    const s = o.score(made);
    if (best === null || s > top) {
      best = made;
      top = s;
    }
    if (o.enough !== undefined && top >= o.enough) break;
  }
  if (best !== null) return best;
  return typeof o.fallback === 'function' ? (o.fallback as () => T)() : o.fallback;
}

export interface ScatterOptions<T> {
  /** Places to choose among, such as `g.cells`, or a function that draws one. */
  from: readonly T[] | ((random: Random) => T);
  /** Least distance between two places. */
  gap: number;
  /** Distance between two places, such as `g.distance`. Defaults to that between `Point`s. */
  apart?(a: T, b: T): number;
  /** Whether a place may be used. */
  fits?(place: T, chosen: readonly T[]): boolean;
  /** Places already in use, to keep `gap` away from. */
  taken?: readonly T[];
  /** Most draws when `from` is a function. Defaults to 30 per place. */
  tries?: number;
}

const genLen = (x: number, y: number) => Math.sqrt(x * x + y * y);
const genApart = (a: Point, b: Point) => genLen(a[0] - b[0], a[1] - b[1]);

/**
 * Chooses up to `count` places at least `gap` apart. Returns fewer when no
 * more fit, so check the length.
 */
export function scatter<T>(random: Random, count: number, o: ScatterOptions<T>): T[] {
  const apart =
    o.apart ??
    ((a: T, b: T) => {
      if (!Array.isArray(a))
        throw new Error('scatter needs `apart` for places that are not points');
      return genApart(a as unknown as Point, b as unknown as Point);
    });
  const taken = o.taken ?? [];
  const out: T[] = [];
  const offer = (p: T) => {
    for (const q of taken) if (apart(p, q) < o.gap) return;
    for (const q of out) if (apart(p, q) < o.gap) return;
    if (!o.fits || o.fits(p, out)) out.push(p);
  };
  if (typeof o.from === 'function') {
    const tries = o.tries ?? count * 30;
    for (let i = 0; i < tries && out.length < count; i++) offer(o.from(random));
  } else {
    const list = o.from.slice();
    // Shuffles only as far as needed.
    for (let i = 0; i < list.length && out.length < count; i++) {
      const j = random.int(i, list.length - 1);
      const p = list[j];
      list[j] = list[i];
      offer(p);
    }
  }
  return out;
}

/** A random point in whole units inside `bounds`. */
export function randomPoint(random: Random, bounds: Bounds): Point {
  return [
    random.int(Math.ceil(bounds[0]), Math.floor(bounds[2])),
    random.int(Math.ceil(bounds[1]), Math.floor(bounds[3])),
  ];
}

const genMix = (a: Point, b: Point, k: number): Point => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
];

/** Cuts the line from `a` to `b` into `count` equal parts, returning the `count + 1` points. */
export function splitEdge(a: Point, b: Point, count: number): Point[] {
  const out: Point[] = [a];
  for (let i = 1; i < count; i++) out.push(genMix(a, b, i / count));
  out.push(b);
  return out;
}

/**
 * Completes a shape from one half by adding its reflection across the upright
 * line at `x`, in reverse order. A point on that line appears once.
 */
export function mirrorHalf(half: readonly Point[], x: number): Point[] {
  const out = half.slice();
  const n = half.length;
  for (let i = n - 1; i >= 0; i--) {
    if ((i === 0 || i === n - 1) && half[i][0] === x) continue;
    out.push([2 * x - half[i][0], half[i][1]]);
  }
  return out;
}

export interface RoundOptions {
  /** Whether the path is a loop. Defaults to true. */
  closed?: boolean;
  /** Straight pieces in each curve. Defaults to 6. */
  steps?: number;
}

/**
 * Rounds each corner of a path with a curve that starts `cut` units before
 * it, at most halfway along either edge. Give one cut per corner to vary them,
 * with 0 for a sharp corner.
 */
export function roundCorners(
  path: readonly Point[],
  cut: number | readonly number[],
  o: RoundOptions = {},
): Point[] {
  const closed = o.closed ?? true;
  const steps = o.steps ?? 6;
  const n = path.length;
  const out: Point[] = [];
  const push = (p: Point) => {
    const last = out[out.length - 1];
    if (!last || genApart(last, p) > 1e-6) out.push(p);
  };
  for (let i = 0; i < n; i++) {
    const c = path[i];
    const want = typeof cut === 'number' ? cut : (cut[i] ?? 0);
    if (want <= 0 || (!closed && (i === 0 || i === n - 1))) {
      push(c);
      continue;
    }
    const a = path[(i + n - 1) % n];
    const b = path[(i + 1) % n];
    const la = genApart(a, c) || 1;
    const lb = genApart(b, c) || 1;
    // An open path's end edges have no other corner to share with.
    const da = Math.min(want, !closed && i === 1 ? la : la / 2);
    const db = Math.min(want, !closed && i === n - 2 ? lb : lb / 2);
    const p = genMix(c, a, da / la);
    const q = genMix(c, b, db / lb);
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      push(genMix(genMix(p, c, u), genMix(c, q, u), u));
    }
  }
  if (closed && out.length > 1 && genApart(out[0], out[out.length - 1]) <= 1e-6) out.pop();
  return out;
}

/**
 * Corners of an uneven loop inside `bounds`, clockwise from the top left, for
 * an island, a pond, or an arena. `wobble` from 0 to 1 sets how deep its dents
 * go. Smooth it with `roundCorners`. For a race track use `generateTrack`.
 */
export function randomLoop(random: Random, bounds: Bounds, count = 8, wobble = 0.5): Point[] {
  const [l, t, r, b] = bounds;
  const w = r - l;
  const h = b - t;
  const cx = l + w / 2;
  const cy = t + h / 2;
  const out: Point[] = [];
  let dented = false;
  for (let i = 0; i < count; i++) {
    // Walks around the edge of the box, then pulls some corners toward the middle.
    const u = ((i + 0.3 + random.next() * 0.4) / count) * 2 * (w + h);
    let x = l;
    let y = t;
    if (u < w) x = l + u;
    else if (u < w + h) [x, y] = [r, t + u - w];
    else if (u < 2 * w + h) [x, y] = [r - (u - w - h), b];
    else y = b - (u - 2 * w - h);
    dented = !dented && random.next() < 0.5;
    const pull = wobble * (dented ? 0.35 + 0.45 * random.next() : 0.15 * random.next());
    out.push([Math.round(x + (cx - x) * pull), Math.round(y + (cy - y) * pull)]);
  }
  return out;
}

/** Length of a path. Paths here are open unless `closed`. */
export function pathLength(path: readonly Point[], closed = false): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += genApart(path[i - 1], path[i]);
  if (closed && path.length > 1) sum += genApart(path[path.length - 1], path[0]);
  return sum;
}

/**
 * The point a `share` of the way along an open path, from 0 at its start to 1
 * at its end, moved `aside` units to the right of the direction of travel.
 */
export function alongPath(path: readonly Point[], share: number, aside = 0): Point {
  let left = pathLength(path) * Math.max(0, Math.min(1, share));
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const l = genApart(a, b);
    if (!l || (left > l && i < path.length - 1)) {
      left -= l;
      continue;
    }
    const dx = (b[0] - a[0]) / l;
    const dy = (b[1] - a[1]) / l;
    const d = Math.min(left, l);
    return [a[0] + dx * d - dy * aside, a[1] + dy * d + dx * aside];
  }
  return path[0];
}

/**
 * The outline of a strip `width` wide along an open path, with square ends,
 * for a fairway, a road, or a river. Give one width per point to vary it.
 * Keep each stretch longer than it is wide, or the outline folds over itself
 * at sharp turns. `loopGap(outline, 0) > 0` checks that it doesn't.
 */
export function corridor(path: readonly Point[], width: number | readonly number[]): Point[] {
  const n = path.length;
  const dirs: Point[] = [];
  for (let i = 1; i < n; i++) {
    const l = genApart(path[i - 1], path[i]) || 1;
    dirs.push([(path[i][0] - path[i - 1][0]) / l, (path[i][1] - path[i - 1][1]) / l]);
  }
  const left: Point[] = [];
  const right: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = dirs[Math.max(0, i - 1)];
    const b = dirs[Math.min(n - 2, i)];
    let mx = a[0] + b[0];
    let my = a[1] + b[1];
    const m = genLen(mx, my) || 1;
    mx /= m;
    my /= m;
    // Stretches the offset at a turn so both stretches keep their width.
    const k = 1 / Math.max(0.5, mx * a[0] + my * a[1]);
    const half = ((typeof width === 'number' ? width : width[i]) / 2) * k;
    const [x, y] = path[i];
    left.push([x + my * half, y - mx * half]);
    right.push([x - my * half, y + mx * half]);
  }
  return left.concat(right.reverse());
}

function genSeg(px: number, py: number, a: Point, b: Point) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const k = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return genLen(px - a[0] - dx * k, py - a[1] - dy * k);
}

/** Distance from `p` to the nearest part of a path. Loops are closed by default. */
export function distanceToPath(p: Point, path: readonly Point[], closed = true): number {
  const n = path.length;
  if (n === 1) return genApart(p, path[0]);
  let best = Infinity;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const d = genSeg(p[0], p[1], path[i], path[(i + 1) % n]);
    if (d < best) best = d;
  }
  return best;
}

const genSide = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function genSegs(a: Point, b: Point, c: Point, d: Point) {
  if (genSide(a, b, c) * genSide(a, b, d) < 0 && genSide(c, d, a) * genSide(c, d, b) < 0) return 0;
  return Math.min(
    genSeg(a[0], a[1], c, d),
    genSeg(b[0], b[1], c, d),
    genSeg(c[0], c[1], a, b),
    genSeg(d[0], d[1], a, b),
  );
}

/**
 * The narrowest gap between parts of a loop that lie more than `skip` apart
 * along it, or 0 where it crosses itself. Compare it with a track's width,
 * using a path of about 100 points. With a `skip` of 0 it tells whether any
 * outline crosses itself.
 */
export function loopGap(path: readonly Point[], skip: number): number {
  const n = path.length;
  const at = [0];
  for (let i = 0; i < n; i++) at.push(at[i] + genApart(path[i], path[(i + 1) % n]));
  const total = at[n];
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const a = path[i];
    const b = path[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if ((i === 0 && j === n - 1) || at[j] - at[i + 1] < skip || total - at[j + 1] + at[i] < skip)
        continue;
      const c = path[j];
      const d = path[(j + 1) % n];
      // Skips pairs too far apart to matter.
      if (
        Math.min(c[0], d[0]) - Math.max(a[0], b[0]) >= best ||
        Math.min(a[0], b[0]) - Math.max(c[0], d[0]) >= best ||
        Math.min(c[1], d[1]) - Math.max(a[1], b[1]) >= best ||
        Math.min(a[1], b[1]) - Math.max(c[1], d[1]) >= best
      )
        continue;
      const g = genSegs(a, b, c, d);
      if (g < best) best = g;
      if (best === 0) return 0;
    }
  }
  return best;
}

/** Ground for `reachFrom`, in the same terms as `arena()`. */
export interface ReachGround {
  /** The edge of the ground. */
  outline: readonly Point[];
  /** Areas the body can't cross, such as solid islands or water. */
  blocks?: readonly (readonly Point[])[];
  /** Areas that count as longer to cross, such as sand at a `cost` of 2. Affects `distance` and `route`. */
  slow?: readonly { outline: readonly Point[]; cost: number }[];
  walls?: readonly Wall[];
  posts?: readonly Post[];
  /** Radius of the body that travels. */
  radius: number;
  /** Size of the cells checked. Defaults to `radius`. Smaller is finer and slower. */
  cell?: number;
}

/** Where a body can travel, found by `reachFrom`. */
export interface Reached {
  /** Share of the open ground that was reached, from 0 to 1. */
  readonly share: number;
  /** Whether the body's center can get within `near` of `p`. Defaults to one cell. */
  has(p: Point, near?: number): boolean;
  /**
   * How far the body travels from the start to `p` around obstacles, or
   * Infinity when it can't get within `near` of it.
   */
  distance(p: Point, near?: number): number;
  /**
   * A short way from the start to `p` as a few straight stretches, both ends
   * included. Empty when `p` can't be reached. Its stretches hint at how many
   * moves or strokes the trip takes.
   */
  route(p: Point, near?: number): Point[];
}

/**
 * Finds where a round body can travel from `from` without touching anything.
 * Use it to check that goals can be reached and no ground is shut off, and to
 * measure the way there. Start from the goal to guide a bot toward it. On a
 * grid, use `flood` for the same.
 */
export function reachFrom(ground: ReachGround, from: Point): Reached {
  const { outline, radius } = ground;
  const blocks = ground.blocks ?? [];
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const [x, y] of outline) {
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x);
    b = Math.max(b, y);
  }
  // Keeps the work bounded on large ground.
  const least = Math.max(Math.sqrt(((r - l) * (b - t)) / 10000), 1e-6);
  const cell = Math.max(ground.cell ?? (radius || least * 2), least);
  const cols = Math.max(1, Math.ceil((r - l) / cell));
  const rows = Math.max(1, Math.ceil((b - t) / cell));
  const size = cols * rows;
  const cx = (i: number) => l + ((i % cols) + 0.5) * cell;
  const cy = (i: number) => t + (Math.floor(i / cols) + 0.5) * cell;
  const colOf = (x: number) => Math.max(0, Math.min(cols - 1, Math.floor((x - l) / cell)));
  const rowOf = (y: number) => Math.max(0, Math.min(rows - 1, Math.floor((y - t) / cell)));
  const open = new Uint8Array(size);

  // Fills each row between the crossings of an outline.
  const fill = (shape: readonly Point[], v: number, into = open) => {
    for (let row = 0; row < rows; row++) {
      const y = cy(row * cols);
      const xs: number[] = [];
      for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
        const p = shape[i];
        const q = shape[j];
        if (p[1] > y !== q[1] > y) xs.push(p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]));
      }
      xs.sort((m, n) => m - n);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let col = colOf(xs[k]); col <= colOf(xs[k + 1]); col++) {
          const x = cx(col);
          if (x >= xs[k] && x < xs[k + 1]) into[row * cols + col] = v;
        }
    }
  };
  const shut = (p: Point, q: Point, d: number) => {
    const c0 = colOf(Math.min(p[0], q[0]) - d);
    const c1 = colOf(Math.max(p[0], q[0]) + d);
    const r1 = rowOf(Math.max(p[1], q[1]) + d);
    for (let row = rowOf(Math.min(p[1], q[1]) - d); row <= r1; row++)
      for (let col = c0; col <= c1; col++) {
        const i = row * cols + col;
        if (open[i] && genSeg(cx(i), cy(i), p, q) < d) open[i] = 0;
      }
  };
  const rim = (shape: readonly Point[]) => {
    for (let i = 0; i < shape.length; i++) shut(shape[i], shape[(i + 1) % shape.length], radius);
  };

  fill(outline, 1);
  for (const s of blocks) fill(s, 0);
  rim(outline);
  for (const s of blocks) rim(s);
  for (const w of ground.walls ?? []) shut(w.from, w.to, radius);
  for (const p of ground.posts ?? []) shut(p.at, p.at, radius + p.r);

  const each = (p: Point, near: number, see: (i: number, d: number) => void) => {
    const c1 = colOf(p[0] + near);
    const r1 = rowOf(p[1] + near);
    for (let row = rowOf(p[1] - near); row <= r1; row++)
      for (let col = colOf(p[0] - near); col <= c1; col++) {
        const i = row * cols + col;
        const d = genLen(cx(i) - p[0], cy(i) - p[1]);
        if (d <= near) see(i, d);
      }
  };

  // Starts from the open cell nearest `from`.
  let start = -1;
  let closest = Infinity;
  each(from, cell * 1.5 + radius, (i, d) => {
    if (open[i] && d < closest) {
      start = i;
      closest = d;
    }
  });
  const got = new Uint8Array(size);
  let count = 0;
  if (start >= 0) {
    got[start] = 1;
    const board = {
      size,
      neighbors(i: number) {
        const out: number[] = [];
        const col = i % cols;
        if (col > 0) out.push(i - 1);
        if (col < cols - 1) out.push(i + 1);
        if (i >= cols) out.push(i - cols);
        if (i < size - cols) out.push(i + cols);
        return out;
      },
    };
    const cells = flood(board, start, (i) => open[i] === 1);
    for (const i of cells) got[i] = 1;
    count = cells.length + 1;
  }
  let all = 0;
  for (let i = 0; i < size; i++) all += open[i];

  // Shortest ways, found the first time they are asked for.
  let far: Int32Array | null = null;
  let prev: Int32Array | null = null;
  let cost: Uint8Array | null = null;
  const measure = () => {
    const f = new Int32Array(size).fill(-1);
    const back = new Int32Array(size).fill(-1);
    const c = new Uint8Array(size).fill(1);
    for (const z of ground.slow ?? [])
      fill(z.outline, Math.max(1, Math.min(20, Math.round(z.cost))), c);
    far = f;
    prev = back;
    cost = c;
    if (start < 0) return f;
    f[start] = 0;
    const buckets: number[][] = [[start]];
    for (let d = 0; d < buckets.length; d++) {
      const list = buckets[d];
      if (!list) continue;
      for (const i of list) {
        if (f[i] !== d) continue;
        const x = i % cols;
        const y = (i - x) / cols;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if ((!dx && !dy) || x + dx < 0 || y + dy < 0 || x + dx >= cols || y + dy >= rows)
              continue;
            const j = i + dx + dy * cols;
            if (!got[j]) continue;
            if (dx && dy && (!got[i + dx] || !got[i + dy * cols])) continue;
            const nd = d + (dx && dy ? 7 : 5) * c[j];
            if (f[j] >= 0 && f[j] <= nd) continue;
            f[j] = nd;
            back[j] = i;
            if (!buckets[nd]) buckets[nd] = [];
            buckets[nd].push(j);
          }
      }
    }
    return f;
  };
  const cellAt = (p: Point) => rowOf(p[1]) * cols + colOf(p[0]);
  const inside = (p: Point) =>
    p[0] >= l && p[1] >= t && p[0] < l + cols * cell && p[1] < t + rows * cell;
  /** The reached cell at `p`, or else the nearest one within `near`. */
  const land = (p: Point, near: number) => {
    const here = cellAt(p);
    if (inside(p) && got[here]) return here;
    let best = -1;
    let low = Infinity;
    each(p, near, (i, d) => {
      if (got[i] && d < low) {
        best = i;
        low = d;
      }
    });
    return best;
  };
  const sees = (a: number, b: number) => {
    const ax = cx(a);
    const ay = cy(a);
    const dx = cx(b) - ax;
    const dy = cy(b) - ay;
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (cell / 2));
    const most = Math.max(cost![a], cost![b]);
    for (let k = 1; k < steps; k++) {
      const i = cellAt([ax + (dx * k) / steps, ay + (dy * k) / steps]);
      if (!got[i] || cost![i] > most) return false;
    }
    return true;
  };

  return {
    share: all ? count / all : 0,
    has(p, near = cell) {
      let yes = false;
      each(p, near, (i) => {
        if (got[i]) yes = true;
      });
      return yes;
    },
    distance(p, near = cell) {
      const i = land(p, near);
      if (i < 0) return Infinity;
      const f = far ?? measure();
      return (f[i] * cell) / 5 + (i === cellAt(p) ? 0 : genLen(cx(i) - p[0], cy(i) - p[1]));
    },
    route(p, near = cell) {
      const end = land(p, near);
      if (end < 0) return [];
      if (!far) measure();
      const way: number[] = [];
      for (let i = end; i >= 0; i = prev![i]) way.push(i);
      way.reverse();
      // Skips ahead to the farthest cell in plain view, then drops turns that
      // a later stretch made needless.
      const kept = [way[0]];
      let k = 0;
      while (k < way.length - 1) {
        let j = k + 1;
        while (j + 1 < way.length && sees(way[k], way[j + 1])) j++;
        k = j;
        while (kept.length > 1 && sees(kept[kept.length - 2], way[k])) kept.pop();
        kept.push(way[k]);
      }
      const out: Point[] = kept.map((i) => [cx(i), cy(i)]);
      out[0] = from;
      if (out.length === 1) out.push(p);
      else out[out.length - 1] = p;
      return out;
    },
  };
}
