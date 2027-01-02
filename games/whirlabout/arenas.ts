// The hand-built arenas: their hedges, where players start, and the way around.
import { clampTo, court, gapBetween as gap, type SportSpot } from 'zolvery';

export const W = 1000;
export const H = 620;
export const CX = W / 2;
export const MID = H / 2;
/** Radius of a player. */
export const SIZE = 20;

export const field = court({ width: W, height: H, corner: 40 });

/** A hedge: a rounded bar from (ax, ay) to (bx, by), `r` thick each side. */
export interface Hedge {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
}

export interface Ground {
  id: string;
  name: string;
  hedges: Hedge[];
  /** Six starts, ordered so that the first few are spread out. */
  starts: SportSpot[];
  /** Where power-ups appear. */
  gifts: SportSpot[];
  nodes: SportSpot[];
  far: number[][];
  hop: number[][];
}

type Bar = [number, number, number, number, number?];
type XY = [number, number];

const bush = (x: number, y: number, r = 34): Bar => [x, y, x, y, r];
/** Bars given from the middle, turned half round for the other side. */
const both = (bars: Bar[]): Bar[] => [
  ...bars,
  ...bars.map(([a, b, c, d, r]): Bar => [-a, -b, -c, -d, r]),
];
/** Starts given from the middle in pairs that face each other. */
const pairs = (list: XY[]): XY[] =>
  list.flatMap(([x, y]): XY[] => [
    [x, y],
    [-x, -y],
  ]);

const PLANS: { id: string; name: string; bars: Bar[]; starts: XY[]; gifts: XY[] }[] = [
  {
    id: 'clover',
    name: 'Clover Lawn',
    bars: [bush(-170, -110), bush(170, -110), bush(-170, 110), bush(170, 110)],
    starts: pairs([
      [-410, 0],
      [-150, -240],
      [250, -240],
    ]),
    gifts: [
      [0, 0],
      ...pairs([
        [-320, 0],
        [0, -200],
      ]),
    ],
  },
  {
    id: 'lanes',
    name: 'Long Lanes',
    bars: [[-90, -120, 90, -120], [-90, 120, 90, 120], ...both([[-290, -70, -290, 70]])],
    starts: pairs([
      [-420, 0],
      [-160, -235],
      [240, -235],
    ]),
    gifts: [
      [0, 0],
      ...pairs([
        [-200, 0],
        [0, -220],
      ]),
    ],
  },
  {
    id: 'cross',
    name: 'Crossroads',
    bars: both([[-230, 0, -130, 0], [0, -200, 0, -120], bush(-310, -160, 24), bush(-310, 160, 24)]),
    starts: pairs([
      [-410, 0],
      [-150, -230],
      [150, -230],
    ]),
    gifts: [
      [0, 0],
      ...pairs([
        [-330, 0],
        [-150, -140],
        [150, -140],
      ]),
    ],
  },
  {
    id: 'ring',
    name: 'Rose Ring',
    bars: [
      [-60, -130, 60, -130],
      [-60, 130, 60, 130],
      ...both([[-170, -50, -170, 50], bush(-340, -170, 26), bush(-340, 170, 26)]),
    ],
    starts: pairs([
      [-410, 0],
      [-200, -235],
      [200, -235],
    ]),
    gifts: [
      [0, 0],
      ...pairs([
        [-290, 0],
        [0, -225],
      ]),
    ],
  },
  {
    id: 'orchard',
    name: 'Orchard',
    bars: [
      ...both([
        bush(-110, -90, 26),
        bush(-110, 110, 26),
        bush(-270, -150, 30),
        bush(-290, 130, 30),
        bush(0, -220, 24),
      ]),
    ],
    starts: pairs([
      [-430, 0],
      [-120, -250],
      [330, -220],
    ]),
    gifts: [
      [0, 0],
      ...pairs([
        [-230, 0],
        [-180, -230],
        [330, -60],
      ]),
    ],
  },
];

const spot = ([x, y]: XY): SportSpot => ({ x: CX + x, y: MID + y });

function off(h: Hedge, x: number, y: number) {
  const dx = x < h.ax ? h.ax - x : x > h.bx ? x - h.bx : 0;
  const dy = y < h.ay ? h.ay - y : y > h.by ? y - h.by : 0;
  return Math.sqrt(dx * dx + dy * dy);
}

function toSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const u = clampTo(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  const ex = ax + dx * u - px;
  const ey = ay + dy * u - py;
  return Math.sqrt(ex * ex + ey * ey);
}

function between(h: Hedge, ax: number, ay: number, bx: number, by: number) {
  const flat = h.ay === h.by;
  const s1 = flat ? ay - h.ay : ax - h.ax;
  const s2 = flat ? by - h.ay : bx - h.ax;
  if (s1 * s2 < 0) {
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

/** Pushes something of radius `r` out of the hedges. True when it touched one. */
export function shove(g: Ground, b: SportSpot & { vx?: number; vy?: number }, r = SIZE): boolean {
  let hit = false;
  for (const h of g.hedges) {
    const least = h.r + r;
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

/** Whether something of radius `r` can go straight from a to b past every hedge. */
export function clear(g: Ground, a: SportSpot, b: SportSpot, r = SIZE - 4): boolean {
  const lo = Math.min(a.x, b.x);
  const hi = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  for (const h of g.hedges) {
    const least = h.r + r;
    if (h.bx < lo - least || h.ax > hi + least || h.by < top - least || h.ay > bottom + least)
      continue;
    const d = between(h, a.x, a.y, b.x, b.y);
    if (d >= least) continue;
    const ends = Math.min(off(h, a.x, a.y), off(h, b.x, b.y));
    if (ends < least && d > 0 && d >= ends - 3) continue;
    return false;
  }
  return true;
}

/** A spot moved out of hedges and inside the edges. */
export function stand(g: Ground, x: number, y: number, r = SIZE + 2): SportSpot {
  const s = { x, y };
  field.fence(s, r);
  shove(g, s, r);
  field.fence(s, r);
  return s;
}

const AROUND: XY[] = [
  [1, 0],
  [0.71, 0.71],
  [0, 1],
  [-0.71, 0.71],
  [-1, 0],
  [-0.71, -0.71],
  [0, -1],
  [0.71, -0.71],
];

function build(plan: (typeof PLANS)[number]): Ground {
  const hedges = plan.bars.map(([a, b, c, d, r = 15]) => ({
    ax: CX + Math.min(a, c),
    ay: MID + Math.min(b, d),
    bx: CX + Math.max(a, c),
    by: MID + Math.max(b, d),
    r,
  }));
  const g: Ground = {
    id: plan.id,
    name: plan.name,
    hedges,
    starts: plan.starts.map(spot),
    gifts: plan.gifts.map(spot),
    nodes: [],
    far: [],
    hop: [],
  };
  for (const h of hedges) {
    const r = h.r + SIZE + 14;
    const ends: XY[] =
      h.ax === h.bx && h.ay === h.by
        ? [[h.ax, h.ay]]
        : [
            [h.ax, h.ay],
            [h.bx, h.by],
          ];
    for (const [x, y] of ends)
      for (const [ux, uy] of AROUND) {
        if (ends.length > 1 && (ux || uy) && !(ux && uy)) continue;
        if (ends.length === 1 && !(ux && uy)) continue;
        const n = { x: x + ux * r * 1.1, y: y + uy * r * 1.1 };
        const kept = stand(g, n.x, n.y, SIZE + 4);
        if (gap(n, kept) > 1 || g.nodes.some((m) => gap(m, n) < 30)) continue;
        g.nodes.push(n);
      }
  }
  const N = g.nodes.length;
  const far = g.nodes.map((a, i) =>
    g.nodes.map((b, j) => (i === j ? 0 : clear(g, a, b) ? gap(a, b) : Infinity)),
  );
  const hop = g.nodes.map((_, i) => g.nodes.map((_, j) => (far[i][j] < Infinity ? j : -1)));
  for (let k = 0; k < N; k++)
    for (let i = 0; i < N; i++) {
      const ik = far[i][k];
      if (ik === Infinity) continue;
      for (let j = 0; j < N; j++) {
        const d = ik + far[k][j];
        if (d < far[i][j]) {
          far[i][j] = d;
          hop[i][j] = hop[i][k];
        }
      }
    }
  g.far = far;
  g.hop = hop;
  return g;
}

const built: Ground[] = [];

export const ARENAS = PLANS.map(({ id, name }) => ({ id, name }));

/** Arena `i`, with its ways around worked out the first time it is asked for. */
export function ground(i: number): Ground {
  const k = PLANS[i] ? i : 0;
  built[k] ??= build(PLANS[k]);
  return built[k];
}

/** The next place to head for on the way around the hedges from `a` to `b`. */
export function route(g: Ground, a: SportSpot, b: SportSpot): SportSpot {
  if (clear(g, a, b)) return b;
  const from: number[] = [];
  const gone: number[] = [];
  const to: number[] = [];
  const left: number[] = [];
  for (let i = 0; i < g.nodes.length; i++) {
    const n = g.nodes[i];
    if (clear(g, a, n)) {
      from.push(i);
      gone.push(gap(a, n));
    }
    if (clear(g, n, b)) {
      to.push(i);
      left.push(gap(n, b));
    }
  }
  let best = Infinity;
  let first = -1;
  let last = -1;
  for (let i = 0; i < from.length; i++) {
    if (gone[i] >= best) continue;
    const row = g.far[from[i]];
    for (let j = 0; j < to.length; j++) {
      const d = gone[i] + row[to[j]] + left[j];
      if (d < best) {
        best = d;
        first = from[i];
        last = to[j];
      }
    }
  }
  if (first < 0) return b;
  let k = first;
  while (gap(a, g.nodes[k]) < 14) {
    if (k === last) return b;
    k = g.hop[k][last];
  }
  return g.nodes[k];
}
