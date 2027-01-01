// Seeded race tracks made of straights and circular bends.
import type { Random } from '../api';
import { bendPath, crossAt, fitBends } from './bends';
import { flood } from './flood';
import { type Bounds, generate, loopGap, pathLength } from './generate';
import { grid } from './grid';
import type { TrackCorner } from './pad';
import type { Point } from './physics';

export interface TrackOptions {
  /** The area the middle of the track stays inside, as [left, top, right, bottom]. */
  bounds: Bounds;
  /** Least distance between the middles of two stretches of track. Use a little more than its width. */
  gap: number;
  /** Radius of the tightest bends. Defaults to half of `gap`. */
  radius?: number;
  /** How winding the track is, from 0 for a plain oval to 1 for many bends. Defaults to 0.5. */
  winding?: number;
  /**
   * Chance from 0 to 1 that the track crosses over itself once, like a figure
   * eight. Needs an area about twice as long as it is wide. Defaults to 0.
   * `raceTrack(corners).crossings()` finds the place for a bridge.
   */
  cross?: number;
  /** Whether a track suits the game, on top of the checks for room and bend radius. */
  playable?(corners: TrackCorner[]): boolean;
  /** How good a playable track is. With it the best of all tries wins. */
  score?(corners: TrackCorner[]): number;
  /** Most tracks to try. Defaults to 12. */
  tries?: number;
  /** A known good track for when none fits. Defaults to an oval around `bounds`. */
  fallback?: TrackCorner[] | (() => TrackCorner[]);
}

const trLen = (x: number, y: number) => Math.sqrt(x * x + y * y);
const trApart = (a: readonly number[], b: readonly number[]) => trLen(a[0] - b[0], a[1] - b[1]);
const trBetween = (r: Random, a: number, b: number) => a + (b - a) * r.next();

/** How far a loop turns in all, counting a right angle as 1. */
function trTurning(c: readonly TrackCorner[]) {
  const { dx, dy } = fitBends(c);
  let sum = 0;
  for (let i = 0; i < c.length; i++) {
    const j = (i + 1) % c.length;
    sum += 1 - (dx[i] * dx[j] + dy[i] * dy[j]);
  }
  return sum;
}

/** Splits `total` into `count` uneven parts of at least `least`. */
function trSplit(r: Random, total: number, count: number, least: number): number[] {
  const weights = Array.from({ length: count }, () => 0.2 + r.next());
  const sum = weights.reduce((a, b) => a + b, 0);
  const slack = Math.max(0, total - count * least);
  const out = [0];
  for (let i = 0; i < count; i++) out.push(out[i] + least + (slack * weights[i]) / sum);
  out[count] = total;
  return out;
}

/** Whether the filled cells form one piece in which no two cells touch only at a corner. */
function trWhole(g: boolean[][]): boolean {
  const rows = g.length;
  const cols = g[0].length;
  for (let i = 0; i < rows - 1; i++)
    for (let j = 0; j < cols - 1; j++)
      if (g[i][j] === g[i + 1][j + 1] && g[i][j + 1] === g[i + 1][j] && g[i][j] !== g[i][j + 1])
        return false;
  const cells = g.flat();
  const first = cells.indexOf(true);
  const reached = flood(grid(rows, cols), first, (k) => cells[k]).length + 1;
  return reached === cells.filter(Boolean).length;
}

/** The outline of the filled cells, clockwise, as [column, row] corners. */
function trOutline(g: boolean[][]): Point[] {
  const rows = g.length;
  const cols = g[0].length;
  const at = (i: number, j: number) => i >= 0 && j >= 0 && i < rows && j < cols && g[i][j];
  let i0 = 0;
  let j0 = 0;
  while (!at(i0, j0)) {
    j0++;
    if (j0 === cols) {
      j0 = 0;
      i0++;
    }
  }
  const D = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  // The cell ahead on the right of a corner, for each heading.
  const R = [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, -1],
  ];
  const out: Point[] = [];
  let x = j0;
  let y = i0;
  let h = 0;
  do {
    out.push([x, y]);
    for (;;) {
      x += D[h][0];
      y += D[h][1];
      const left = (h + 3) % 4;
      if (at(y + R[left][1], x + R[left][0])) h = left;
      else if (!at(y + R[h][1], x + R[h][0])) h = (h + 1) % 4;
      else continue;
      break;
    }
  } while (x !== j0 || y !== i0);
  return out;
}

/** Turn at corner `i`: positive to the right. */
function trTurn(p: readonly (readonly number[])[], i: number) {
  const n = p.length;
  const a = p[(i + n - 1) % n];
  const b = p[i];
  const c = p[(i + 1) % n];

  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
}

function trCrossings(path: readonly Point[]): [number, number, number][] {
  const n = path.length;
  const at = [0];
  for (let i = 0; i < n; i++) at.push(at[i] + trApart(path[i], path[(i + 1) % n]));
  const out: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = path[i];
    const b = path[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = path[j];
      const d = path[(j + 1) % n];
      const hit = crossAt(a[0], a[1], b[0], b[1], c[0], c[1], d[0], d[1]);
      if (!hit) continue;
      const la = at[i + 1] - at[i];
      const lc = at[j + 1] - at[j];
      const cos = ((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1])) / (la * lc);
      out.push([at[i] + hit[0] * la, at[j] + hit[1] * lc, Math.abs(cos)]);
    }
  }
  return out;
}

/** The part of a loop between two distances along it. */
function trPiece(path: readonly Point[], from: number, to: number): Point[] {
  const n = path.length;
  const out: Point[] = [];
  let d = 0;
  for (let i = 0; i < 2 * n; i++) {
    const a = path[i % n];
    const b = path[(i + 1) % n];
    const l = trApart(a, b);
    const mix = (k: number): Point => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    if (l > 0) {
      if (from >= d && from < d + l) out.push(mix((from - d) / l));
      if (d > from && d < to) out.push(a);
      if (to >= d && to < d + l) {
        out.push(mix((to - d) / l));
        break;
      }
    }
    d += l;
  }
  return out;
}

interface TrRules {
  w: number;
  h: number;
  gap: number;
  radius: number;
  /** Room a hairpin needs. */
  least: number;
  /** Size of a dent or a step. */
  unit: number;
  crossed: boolean;
}

function trFits(c: TrackCorner[], o: TrRules): boolean {
  const n = c.length;
  if (n < 3) return false;
  const { bends, dx, dy, edge } = fitBends(c);
  for (let i = 0; i < n; i++) {
    const h = (i + n - 1) % n;
    // No single bend turns much past a right angle, except into a crossing.
    if (edge[i] < 1 || dx[h] * dx[i] + dy[h] * dy[i] < (o.crossed ? -0.8 : -0.45)) return false;
    if (bends[i].turn && bends[i].radius < o.radius * 0.98) return false;
  }
  const path = bendPath(c, 6);
  const skip = 1.6 * o.least;
  if (!o.crossed) return loopGap(path, skip) >= o.gap;
  const x = trCrossings(path);
  if (x.length !== 1 || x[0][2] > 0.35) return false;
  const total = pathLength(path, true);
  const [a, b] = x[0];
  const clear = o.gap * 0.9;
  // Each side of the crossing, closed across its mouth.
  return (
    loopGap(trPiece(path, a + clear, b - clear), skip) >= o.gap &&
    loopGap(trPiece(path, b + clear, a + total - clear), skip) >= o.gap
  );
}

const trBend = (r: Random, o: TrRules, wide = 0.45) =>
  o.radius * (r.next() < wide ? trBetween(r, 1.6, 2.2) : trBetween(r, 1.05, 1.4));

/** Lets wide bends shrink to what fits, keeping every bend at least `radius`. */
function trSettle(c: TrackCorner[], o: TrRules): TrackCorner[] {
  // Tight bends claim their room first, then the widest take what is left.
  const base = c.map(([x, y]): TrackCorner => [x, y, o.radius]);
  const { bends, edge } = fitBends(base);
  const n = c.length;
  const extra = c.map(([, , r], i) => Math.max(0, bends[i].cut * (r / o.radius - 1)));
  const room = edge.map((e, i) => Math.max(0, e - bends[i].cut - bends[(i + 1) % n].cut));
  const k = extra.map(() => 0);
  const order = extra.map((_, i) => i).sort((x, y) => extra[y] - extra[x] || x - y);
  for (const i of order) {
    if (extra[i] <= 0) continue;
    const h = (i + n - 1) % n;
    const got = Math.min(extra[i], room[h], room[i]);
    room[h] -= got;
    room[i] -= got;
    k[i] = got / extra[i];
  }
  return c.map(([x, y], i) => [
    x,
    y,
    bends[i].turn ? o.radius * (1 + (extra[i] * k[i]) / bends[i].cut) : o.radius,
  ]);
}

/** The outline of a block with bites taken out of it, for hooks, hairpins, and notches. */
function trCarved(r: Random, o: TrRules, winding: number): TrackCorner[] | null {
  const { least } = o;
  // Gentler tracks use a coarser grid.
  const cell = Math.max(least, o.h / (2 + 4 * winding), o.w / (4 + 4 * winding));
  const cols = Math.min(8, Math.floor(o.w / cell + 1e-9));
  const rows = Math.min(6, Math.floor(o.h / cell + 1e-9));
  if (rows < 2 || cols < 2) return null;
  let g = Array.from({ length: rows }, () => Array.from({ length: cols }, () => true));
  const cells = cols * rows;
  const bites = Math.max(1, Math.round((1 + cells / 8) * (0.4 + winding) * trBetween(r, 0.6, 1.3)));
  const keep = Math.ceil(cells * (0.7 - 0.3 * winding));
  let left = cells;
  const cutOut = (side: number, from: number, span: number, depth: number) => {
    const next = g.map((row) => row.slice());
    let cut = 0;
    for (let a = from; a < from + span; a++)
      for (let d = 0; d < depth; d++) {
        const i = side === 0 ? d : side === 2 ? rows - 1 - d : a;
        const j = side === 3 ? d : side === 1 ? cols - 1 - d : a;
        if (next[i][j]) {
          next[i][j] = false;
          cut++;
        }
      }
    if (!cut || left - cut < keep || !trWhole(next)) return false;
    // The track still reaches every side of the area.
    if (!next[0].some(Boolean) || !next[rows - 1].some(Boolean)) return false;
    if (!next.some((row) => row[0]) || !next.some((row) => row[cols - 1])) return false;
    g = next;
    left -= cut;
    return true;
  };
  let done = 0;
  const depth = (deep = rows) => {
    const most = Math.max(1, Math.min(deep - 1, Math.ceil(deep * (0.3 + 0.5 * winding))));
    return r.int(Math.max(1, Math.floor(most / 2)), most);
  };
  const half = Math.max(1, Math.floor(cols / 2));
  // The bottom stays a long straight. The first cut, from the top, sets the shape.
  const shape = r.int(0, 2);
  if (shape === 0 || cols < 3) {
    const span = r.int(1, half);
    if (cutOut(0, cols - span, span, depth())) done++;
  } else if (shape === 1) {
    const span = r.int(1, Math.min(half, cols - 2));
    if (cutOut(0, r.int(1, cols - 1 - span), span, depth())) done++;
  } else {
    const span = Math.max(1, Math.floor((cols - 1) / 2));
    if (cutOut(0, 0, r.int(1, span), depth())) done++;
    const other = r.int(1, span);
    if (cutOut(0, cols - other, other, depth())) done++;
  }
  for (let t = 0; t < bites * 6 && done < bites; t++) {
    const side = r.pick(winding > 0.6 ? [0, 1, 2, 3] : [0, 1, 3]);
    const across = side % 2 ? rows : cols;
    const span = r.int(1, Math.max(1, Math.floor(across / 2)));
    const d = depth(side % 2 ? cols : rows);
    if (cutOut(side, r.int(0, across - span), span, d)) done++;
  }
  if (!done) return null;
  const xs = trSplit(r, o.w, cols, least);
  const ys = trSplit(r, o.h, rows, least);
  return trOutline(g).map(([i, j]): TrackCorner => [xs[i], ys[j], trBend(r, o)]);
}

/** The corners of a dent pressed to the right of the stretch from `p` to `q`. */
function trDent(
  r: Random,
  p: TrackCorner,
  q: TrackCorner,
  o: TrRules,
  deep: number,
): TrackCorner[] | null {
  const l = trApart(p, q);
  const { unit } = o;
  if (l < unit * 2.5) return null;
  const ux = (q[0] - p[0]) / l;
  const uy = (q[1] - p[1]) / l;
  const span = Math.min(l - unit * 0.4, unit * trBetween(r, 2.2, 3.2));
  const from = unit * 0.2 + (l - unit * 0.4 - span) * r.next();
  const depth = Math.min(span * 0.4, unit * deep * trBetween(r, 0.8, 1.2));
  const on = (d: number, inward: number): TrackCorner => [
    p[0] + ux * d - uy * inward,
    p[1] + uy * d + ux * inward,
    trBend(r, o, 0.25),
  ];
  const out: TrackCorner[] = [];
  if (from > unit * 0.75) out.push(on(from, 0));
  if (span > depth * 3 && r.next() < 0.4) {
    // A flat-bottomed dent.
    out.push(on(from + depth * 1.1, depth), on(from + span - depth * 1.1, depth));
  } else out.push(on(from + span * trBetween(r, 0.4, 0.6), depth));
  if (l - from - span > unit * 0.75) out.push(on(from + span, 0));
  return out;
}

/** An open loop above a long straight, with a slanted side, a step, or dents. */
function trOpen(r: Random, o: TrRules, winding: number): TrackCorner[] | null {
  const { w, h, unit } = o;
  const lean = (most: number) => (r.next() < 0.5 ? trBetween(r, 0.1, most) : 0);
  const box: TrackCorner[] = [
    [w * lean(0.2), 0, trBend(r, o, 0.5)],
    [w, h * lean(0.35), trBend(r, o, 0.5)],
    [w, h, trBend(r, o, 0.5)],
    [0, h, trBend(r, o, 0.5)],
  ];
  if (winding <= 0) return box;
  if (h > unit * 1.8 && w > unit * 3.5 && r.next() < 0.3) {
    // A dogleg: the far side steps inward partway along.
    const drop = Math.min(h - unit * 1.05, unit * trBetween(r, 0.6, 1.1));
    const at = w * trBetween(r, 0.3, 0.5);
    const run = drop * trBetween(r, 0.6, 1.6);
    const pts: Point[] = [
      [0, 0],
      [at, 0],
      [at + run, drop],
      [w, drop],
      [w, h],
      [w * lean(0.2), h],
    ];
    return pts.map(([x, y]): TrackCorner => [x, y, trBend(r, o, 0.5)]);
  }
  const dents = 1 + (r.next() < winding - 0.2 ? 1 : 0);
  const into = new Map<number, TrackCorner[]>();
  for (const i of [0, ...r.shuffle(winding > 0.6 ? [1, 2, 3] : [1, 3])]) {
    if (into.size >= dents) break;
    const d = trDent(r, box[i], box[(i + 1) % 4], o, 0.6 + 0.5 * winding);
    if (d) into.set(i, d);
  }
  if (!into.size) return null;
  return box.flatMap((c, i) => [c, ...(into.get(i) ?? [])]);
}

/** Stretches an outline back out to fill the area. */
function trFill(c: TrackCorner[], o: TrRules): TrackCorner[] {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const [x, y] of c) {
    l = Math.min(l, x);
    r = Math.max(r, x);
    t = Math.min(t, y);
    b = Math.max(b, y);
  }
  return c.map(([x, y, rad]) => [((x - l) * o.w) / (r - l), ((y - t) * o.h) / (b - t), rad]);
}

/** A figure eight whose two long stretches cross near a right angle. */
function trEight(r: Random, o: TrRules): TrackCorner[] {
  const { w, h } = o;
  const run = Math.min(h * trBetween(r, 0.95, 1.2), w - o.least * 1.9);
  const a = o.least * 0.95 + (w - run - o.least * 1.9) * trBetween(r, 0.2, 0.8);
  const b = a + run;
  const lean = () => (r.next() < 0.5 ? 0 : trBetween(r, 0.1, 0.25));
  const pts: Point[] = [
    [0, h * lean()],
    [a, 0],
    [b, h],
    [w - h * lean(), h],
    [w, h * lean()],
    [b, 0],
    [a, h],
    [h * lean(), h],
  ];
  const c = pts.map(([x, y], i): TrackCorner => [x, y, trBend(r, o, i % 3 === 0 ? 0.3 : 0.7)]);
  const out: TrackCorner[] = [];
  c.forEach((p, i) => {
    out.push(p);
    if (i % 4 === 1 || r.next() < 0.5) return;
    // The right-hand loop runs the other way round, so its inside is on the left.
    const q = c[(i + 1) % 8];
    const d = i >= 2 && i < 5 ? trDent(r, q, p, o, 0.6)?.reverse() : trDent(r, p, q, o, 0.6);
    if (d) out.push(...d);
  });
  return out;
}

/** One change that loosens a boxy outline. */
function trLoosen(r: Random, c: TrackCorner[], o: TrRules, winding: number): TrackCorner[] | null {
  const n = c.length;
  const i = r.int(0, n - 1);
  const rot = c.slice(i).concat(c.slice(0, i));
  const a = rot[n - 1];
  const p = rot[0];
  const q = rot[1];
  const l = trApart(p, q);
  const la = trApart(a, p);
  const mix = (u: TrackCorner, v: TrackCorner, k: number, rad: number): TrackCorner => [
    u[0] + (v[0] - u[0]) * k,
    u[1] + (v[1] - u[1]) * k,
    rad,
  ];
  const kind = r.int(0, 3);
  // The longest stretch stays whole, to start the lap on.
  let main = 0;
  for (let k = 1; k < n; k++)
    if (trApart(rot[k], rot[(k + 1) % n]) > trApart(rot[main], rot[(main + 1) % n])) main = k;
  if (main === 0 || (kind === 0 && main === n - 1)) return null;
  if (kind === 0) {
    // Slides one corner along a neighboring stretch, slanting the other.
    const k = trBetween(r, 0.2, 0.45);
    rot[0] = r.next() < 0.5 ? mix(p, q, k, p[2]) : mix(p, a, k, p[2]);
    return rot;
  }
  if (kind === 1) {
    // Replaces a step with one slanted stretch.
    if (n < 6 || trTurn(rot, 0) * trTurn(rot, 1) > 0) return null;
    const b = rot[2];
    const ka = Math.min(0.6, (o.gap * trBetween(r, 0.5, 1.4)) / la);
    const kb = Math.min(0.6, (o.gap * trBetween(r, 0.5, 1.4)) / trApart(q, b));
    rot[0] = mix(p, a, ka, trBend(r, o, 0.5));
    rot[1] = mix(q, b, kb, trBend(r, o, 0.5));
    return rot;
  }
  if (kind === 2) {
    // Cuts a corner off with a slanted stretch.
    const da = Math.min(la * 0.7, o.gap * trBetween(r, 0.9, 2));
    const db = Math.min(l * 0.7, o.gap * trBetween(r, 0.9, 2));
    return [
      mix(p, a, da / la, trBend(r, o, 0.5)),
      mix(p, q, db / l, trBend(r, o, 0.5)),
      ...rot.slice(1),
    ];
  }
  const d = trDent(r, p, q, o, 0.5 + 0.4 * winding);
  return d && [p, ...d, ...rot.slice(1)];
}

/** Starts the lap partway along the longest straight that crosses nothing. */
function trStart(c: TrackCorner[], crossed: boolean): TrackCorner[] {
  const n = c.length;
  const { bends } = fitBends(c);
  let best = -1;
  let most = 0;
  for (let i = 0; i < n; i++) {
    const a = c[i];
    const b = c[(i + 1) % n];
    const free = trApart(a, b) - bends[i].cut - bends[(i + 1) % n].cut;
    if (free <= most) continue;
    if (crossed) {
      let hit = false;
      for (let j = 2; j < n - 1 && !hit; j++) {
        const d = c[(i + j) % n];
        const e = c[(i + j + 1) % n];
        hit = !!crossAt(a[0], a[1], b[0], b[1], d[0], d[1], e[0], e[1]);
      }
      if (hit) continue;
    }
    most = free;
    best = i;
  }
  if (best < 0 || most < 4) return c;
  const a = c[best];
  const b = c[(best + 1) % n];
  const k = (bends[best].cut + most * 0.3) / trApart(a, b);
  const s: TrackCorner = [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    0,
  ];
  return [s, ...c.slice(best + 1), ...c.slice(0, best + 1)];
}

/**
 * Makes a new closed race track of straights and bends, with room between its
 * stretches and no bend tighter than `radius`. The lap starts on a long
 * straight. Call it in `setup`, keep the few corners it returns in state, and
 * build the track from them with `raceTrack(corners)`.
 */
export function generateTrack(random: Random, o: TrackOptions): TrackCorner[] {
  const [l, t, r, b] = o.bounds;
  const tall = b - t > r - l;
  const w = tall ? b - t : r - l;
  const h = tall ? r - l : b - t;
  const radius = o.radius ?? o.gap / 2;
  const winding = Math.max(0, Math.min(1, o.winding ?? 0.5));
  const place = (
    c: TrackCorner[],
    flipX: boolean,
    flipY: boolean,
    back: boolean,
    crossed: boolean,
  ) => {
    const out = c.map(([x, y, rad]): TrackCorner => {
      const u = flipX ? w - x : x;
      const v = flipY ? h - y : y;
      return [Math.round(l + (tall ? v : u)), Math.round(t + (tall ? u : v)), Math.floor(rad)];
    });
    return trStart(back ? out.reverse() : out, crossed);
  };
  const least = Math.max(o.gap, 2 * radius);
  const unit = Math.max(least, h * 0.4);
  const most = 7 + 8 * winding * Math.max(1, Math.min(2, h / (least * 2.5)));
  const chance = o.cross ?? 0;
  const cross = chance > 0 && w > h * 0.95 + least * 1.9 && random.next() < chance;
  return generate<TrackCorner[]>(random, {
    tries: o.tries ?? 12,
    playable: o.playable,
    score: o.score,
    make: (rnd, attempt) => {
      const crossed = cross && attempt < 4;
      const rules: TrRules = { w, h, gap: o.gap, radius, least, unit, crossed };
      const open = !crossed && (winding <= 0 || rnd.next() < 0.7 - 0.6 * winding);
      const shape = crossed
        ? trEight(rnd, rules)
        : open
          ? trOpen(rnd, rules, winding)
          : trCarved(rnd, rules, winding);
      if (!shape) return null;
      if (!crossed && trTurning(shape) > most) return null;
      let c = trSettle(trFill(shape, rules), rules);
      if (!trFits(c, rules)) return null;
      const moves = crossed || open ? 0 : Math.round(c.length * 0.5);
      for (let k = 0, kept = 0; k < moves * 3 && kept < moves; k++) {
        const next = trLoosen(rnd, c, rules, winding);
        if (!next) continue;
        const fit = trSettle(trFill(next, rules), rules);
        if (trTurning(fit) <= most && trFits(fit, rules)) {
          c = fit;
          kept++;
        }
      }
      return place(c, rnd.next() < 0.5, rnd.next() < 0.5, rnd.next() < 0.5, crossed);
    },
    fallback:
      o.fallback ??
      (() =>
        place(
          [
            [0, 0, radius],
            [w, 0, radius],
            [w, h, radius],
            [0, h, radius],
          ],
          false,
          false,
          false,
          false,
        )),
  });
}
