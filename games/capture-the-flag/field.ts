// The field, its hedges, and the way around them.
import { clampTo, court, gapBetween as gap, type SportSide, type SportSpot } from 'zolvery';

export const W = 1160;
export const H = 660;
export const CX = W / 2;
export const MID = H / 2;
/** Radius of a runner. */
export const SIZE = 20;
/** Distance of each flag from its end. */
export const BASE = 100;
/** Radius of the circle around each flag that its own side stays out of. */
export const RING = 90;
/** Half the thickness of a hedge. */
export const THICK = 15;
/** Distance of the hedge in front of each flag from its end, and half its length. */
export const SCREEN = 315;
export const SCREEN_HALF = 60;
/** The hedges that split each half into lanes. */
export const SPLIT = { from: 440, to: 520, across: 190 };

export const field = court({ width: W, height: H, line: BASE });

/** A hedge: a rounded bar from (ax, ay) to (bx, by), lying along or across the field. */
export interface Hedge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

const PLAN = [
  [SCREEN, -SCREEN_HALF, SCREEN, SCREEN_HALF],
  [SPLIT.from, -SPLIT.across, SPLIT.to, -SPLIT.across],
  [SPLIT.from, SPLIT.across, SPLIT.to, SPLIT.across],
];

export const HEDGES: Hedge[] = [0, 1].flatMap((side) =>
  PLAN.map(([a, b, c, d]) => {
    const p = field.spot(side, a, b);
    const q = field.spot(side, c, d);
    return {
      ax: Math.min(p.x, q.x),
      ay: Math.min(p.y, q.y),
      bx: Math.max(p.x, q.x),
      by: Math.max(p.y, q.y),
    };
  }),
);

/** Distance from (x, y) to the spine of a hedge. */
function off(h: Hedge, x: number, y: number) {
  const dx = x < h.ax ? h.ax - x : x > h.bx ? x - h.bx : 0;
  const dy = y < h.ay ? h.ay - y : y > h.by ? y - h.by : 0;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Pushes something of radius `r` out of the hedges. True when it touched one. */
export function outOfHedges(b: SportSpot & { vx?: number; vy?: number }, r = SIZE): boolean {
  let hit = false;
  const least = THICK + r;
  for (const h of HEDGES) {
    const cx = clampTo(b.x, h.ax, h.bx);
    const cy = clampTo(b.y, h.ay, h.by);
    let dx = b.x - cx;
    let dy = b.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= least * least) continue;
    let d = Math.sqrt(d2);
    if (d < 1e-6) {
      dx = h.ax === h.bx ? 1 : 0;
      dy = 1 - dx;
      d = 1;
    }
    const nx = dx / d;
    const ny = dy / d;
    b.x = cx + nx * least;
    b.y = cy + ny * least;
    if (b.vx !== undefined && b.vy !== undefined) {
      const into = b.vx * nx + b.vy * ny;
      if (into < 0) {
        b.vx -= nx * into;
        b.vy -= ny * into;
      }
    }
    hit = true;
  }
  return hit;
}

function toSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const u = clampTo(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  const ex = ax + dx * u - px;
  const ey = ay + dy * u - py;
  return Math.sqrt(ex * ex + ey * ey);
}

/** Distance between the line from a to b and the spine of hedge `h`. */
function between(h: Hedge, ax: number, ay: number, bx: number, by: number) {
  const flat = h.ay === h.by;
  const s1 = flat ? ay - h.ay : ax - h.ax;
  const s2 = flat ? by - h.ay : bx - h.ax;
  if (s1 * s2 <= 0 && s1 !== s2) {
    const u = s1 / (s1 - s2);
    const c = flat ? ax + (bx - ax) * u : ay + (by - ay) * u;
    if (flat ? c >= h.ax && c <= h.bx : c >= h.ay && c <= h.by) return 0;
  }
  return Math.min(
    toSeg(h.ax, h.ay, ax, ay, bx, by),
    toSeg(h.bx, h.by, ax, ay, bx, by),
    off(h, ax, ay),
    off(h, bx, by),
  );
}

/**
 * Whether a runner can go straight from a to b without meeting a hedge. A
 * line that starts or ends against a hedge only has to keep from cutting in.
 */
export function clear(ax: number, ay: number, bx: number, by: number, r = SIZE - 4): boolean {
  const least = THICK + r;
  const lo = Math.min(ax, bx) - least;
  const hi = Math.max(ax, bx) + least;
  const top = Math.min(ay, by) - least;
  const bottom = Math.max(ay, by) + least;
  for (const h of HEDGES) {
    if (h.bx < lo || h.ax > hi || h.by < top || h.ay > bottom) continue;
    const d = between(h, ax, ay, bx, by);
    if (d >= least) continue;
    const ends = Math.min(off(h, ax, ay), off(h, bx, by));
    if (ends < least && d > 0 && d >= ends - 3) continue;
    return false;
  }
  return true;
}

// Waypoints around the ends of every hedge, with the shortest ways between them.
const NODES: SportSpot[] = [];
for (const h of HEDGES) {
  const ux = h.ax === h.bx ? 0 : 1;
  const uy = 1 - ux;
  const r = THICK + SIZE + 12;
  for (const [ex, ey, k] of [
    [h.ax, h.ay, -1],
    [h.bx, h.by, 1],
  ])
    for (const [f, s] of [
      [0.85, 0.85],
      [0.85, -0.85],
      [1.05, 0],
    ])
      NODES.push({ x: ex + (ux * k * f - uy * s) * r, y: ey + (uy * k * f + ux * s) * r });
}
const N = NODES.length;
const FAR: number[][] = NODES.map((a, i) =>
  NODES.map((b, j) => (i === j ? 0 : clear(a.x, a.y, b.x, b.y) ? gap(a, b) : Infinity)),
);
const HOP: number[][] = NODES.map((_, i) => NODES.map((_, j) => (FAR[i][j] < Infinity ? j : -1)));
for (let k = 0; k < N; k++)
  for (let i = 0; i < N; i++) {
    const ik = FAR[i][k];
    if (ik === Infinity) continue;
    for (let j = 0; j < N; j++) {
      const d = ik + FAR[k][j];
      if (d < FAR[i][j]) {
        FAR[i][j] = d;
        HOP[i][j] = HOP[i][k];
      }
    }
  }

/** The next place to head for on the way around the hedges from `a` to `b`, and the length of the way. */
export function route(a: SportSpot, b: SportSpot): { x: number; y: number; far: number } {
  const direct = gap(a, b);
  if (clear(a.x, a.y, b.x, b.y)) return { x: b.x, y: b.y, far: direct };
  // Only waypoints near the way are worth trying.
  const lo = Math.min(a.x, b.x) - 160;
  const hi = Math.max(a.x, b.x) + 160;
  const to: number[] = [];
  const left: number[] = [];
  const from: number[] = [];
  const gone: number[] = [];
  for (let i = 0; i < N; i++) {
    const n = NODES[i];
    if (n.x < lo || n.x > hi) continue;
    if (clear(n.x, n.y, b.x, b.y)) {
      to.push(i);
      left.push(gap(n, b));
    }
    if (clear(a.x, a.y, n.x, n.y)) {
      from.push(i);
      gone.push(gap(a, n));
    }
  }
  let best = Infinity;
  let first = -1;
  let last = -1;
  for (let i = 0; i < from.length; i++) {
    if (gone[i] >= best) continue;
    const row = FAR[from[i]];
    for (let j = 0; j < to.length; j++) {
      const d = gone[i] + row[to[j]] + left[j];
      if (d < best) {
        best = d;
        first = from[i];
        last = to[j];
      }
    }
  }
  if (first < 0) return { x: b.x, y: b.y, far: direct };
  let k = first;
  // Step past a waypoint underfoot.
  while (gap(a, NODES[k]) < 12) {
    if (k === last) return { x: b.x, y: b.y, far: best };
    k = HOP[k][last];
  }
  return { x: NODES[k].x, y: NODES[k].y, far: best };
}

/** Whether `p` stands on `side`'s own half. */
export const home = (side: SportSide, p: SportSpot) => field.depth(side, p.x) < CX;

/** A spot moved out of hedges and inside the edges. */
export function stand(x: number, y: number, r = SIZE + 2): SportSpot {
  const s = { x, y };
  field.fence(s, r);
  outOfHedges(s, r);
  return s;
}
