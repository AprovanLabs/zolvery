// Terrain for real-time arenas: obstacles, cover, ground that changes how
// runners move, and the way around them. `arenagen.ts` lays maps out.
// Everything here uses exactly rounded arithmetic. No Date, no DOM.

import type { Random } from '../api';
import { chance } from '../runtime/chance';
import { ARENA_STYLES, type ArenaLayout, layArena } from './arenagen';
import { generate, reachFrom, scatter } from './generate';
import { clampTo } from './pad';
import type { Point } from './physics';
import type { Court, SportSpot } from './sport';

/**
 * The plan of a generated map. `lanes` splits the field lengthwise, `gates`
 * walls it off but for a few gaps, `river` runs water across it with
 * crossings, `island` sets a lake or crag in the middle, `grove` scatters
 * cover, and `fort` builds corners to fight around.
 */
export type ArenaStyle = 'lanes' | 'gates' | 'river' | 'island' | 'grove' | 'fort';

/** What an obstacle is made of. Hedges and water are low; walls, rocks, and trees are tall. */
export type ArenaSolid = 'hedge' | 'wall' | 'rock' | 'tree' | 'water';
/** Ground runners cross: `mud` slows, a `track` speeds up, and a `spring` is a spot to refresh at. */
export type ArenaGround = 'mud' | 'track' | 'spring';
export type ArenaKind = ArenaSolid | ArenaGround;

/** How one half of a map repeats. `four-way` mirrors it across both middle lines. */
export type ArenaSymmetry = 'half-turn' | 'left-right' | 'four-way' | 'none';

/**
 * One piece of terrain: everything within `r` of the line from (ax, ay) to
 * (bx, by). A round piece has both ends in one place.
 */
export interface ArenaPiece {
  kind: ArenaKind;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
}

/** How a kind of terrain behaves. */
export interface ArenaTrait {
  /** Whether it stops throws and sight as well as runners. */
  tall?: boolean;
  /** Share of full speed on this ground. */
  pace?: number;
}

/** A round area to keep free of obstacles, such as a base or a starting place. */
export interface ArenaKeep extends SportSpot {
  r: number;
}

export interface ArenaMapOptions {
  /** The field. Its length runs along x. */
  court: Court | { width: number; height: number };
  /** Radius of a runner. Defaults to 20. */
  radius?: number;
  /** Narrowest way between obstacles. Defaults to 4.5 times `radius`. */
  gap?: number;
  /** Defaults to `half-turn`, which matches `court.spot`. */
  symmetry?: ArenaSymmetry;
  /** Areas kept open. Give those on the left half; their twins are kept too. */
  keep?: readonly ArenaKeep[];
  /** Layouts to draw from. Defaults to all. */
  styles?: readonly ArenaStyle[];
  /** Kinds of obstacle to build with. Defaults to all. */
  solids?: readonly ArenaSolid[];
  /** Kinds of ground to lay. Defaults to all. */
  grounds?: readonly ArenaGround[];
  /** How full of cover a map is, from 0 to 1. Defaults to 0.5. */
  cover?: number;
  /** Fewest separate ways across the middle of the field. Defaults to 2. */
  ways?: number;
  /** Changes how kinds behave. */
  traits?: Partial<Record<ArenaKind, ArenaTrait>>;
  /** Hand-made maps by name, in the same terms as `keep`. */
  fixed?: Record<string, readonly ArenaPiece[]>;
  /** Any further test a generated map must pass. */
  playable?(map: ArenaMap): boolean;
}

/** The next place to head for and the length of the whole way. */
export interface ArenaRoute extends SportSpot {
  far: number;
}

/** An opening across the field, from `from` to `to` along y. */
export interface ArenaOpening extends SportSpot {
  from: number;
  to: number;
  width: number;
}

export interface ArenaMap {
  /** The number this map was made from. */
  readonly seed: number;
  /** The layout it follows, or the name of a hand-made map. */
  readonly style: string;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly solids: readonly ArenaPiece[];
  readonly grounds: readonly ArenaPiece[];
  /** Whether a piece stops throws and sight. */
  tall(piece: ArenaPiece): boolean;
  /** Distance from (x, y) to the nearest obstacle, below 0 inside one. */
  room(x: number, y: number): number;
  /** Pushes something of radius `r` out of obstacles and drops its speed into them. True on contact. */
  push(b: SportSpot & { vx?: number; vy?: number }, r?: number): boolean;
  /** The nearest place to (x, y) where something of radius `r` fits. */
  stand(x: number, y: number, r?: number): SportSpot;
  /** Whether something of radius `r` can go straight from a to b. */
  clear(ax: number, ay: number, bx: number, by: number, r?: number): boolean;
  /** Whether nothing tall stands between a and b. */
  sight(a: SportSpot, b: SportSpot, r?: number): boolean;
  /** The share of the way from a to b, 0 to 1, before meeting an obstacle. `low` counts low ones too. */
  cast(a: SportSpot, b: SportSpot, r?: number, low?: boolean): number;
  /** Where to head from `a` to reach `b` around obstacles and mud. */
  route(a: SportSpot, b: SportSpot): ArenaRoute;
  /** The whole way from `a` to `b`, both ends included. */
  path(a: SportSpot, b: SportSpot): SportSpot[];
  /** The ground at (x, y), or null. */
  under(x: number, y: number): ArenaPiece | null;
  /** Share of full speed at (x, y). */
  pace(x: number, y: number): number;
  /** Openings across the field at `x`, over a band `deep` to either side. */
  openings(x: number, deep?: number): ArenaOpening[];
  /** A place near `from` hidden from `threat`, or null. */
  shelter(from: SportSpot, threat: SportSpot, within?: number): SportSpot | null;
  /** Up to `count` open places spread over the field, for starts or pickups. */
  spread(count: number, random?: Random): SportSpot[];
  /** Whether every open place can be reached from every other. */
  joined(): boolean;
}

export interface ArenaMaps {
  /**
   * Draws a map and returns the number to keep in state. `choice` names a
   * hand-made map or a style; anything else draws from every style.
   */
  draw(random: Random, choice?: string): number;
  /** The number of a hand-made map. */
  fixed(name: string): number;
  /** The map for a number from `draw`. Cheap to call every step. */
  of(seed: number): ArenaMap;
}

const TRAITS: Record<ArenaKind, ArenaTrait> = {
  hedge: {},
  water: {},
  wall: { tall: true },
  rock: { tall: true },
  tree: { tall: true },
  mud: { pace: 0.6 },
  track: { pace: 1.25 },
  spring: { pace: 1 },
};
const isGround = (k: ArenaKind) => k === 'mud' || k === 'track' || k === 'spring';

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Distance from (px, py) to the line from a to b. */
function toLine(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let u = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  u = clampTo(u, 0, 1);
  const ex = ax + dx * u - px;
  const ey = ay + dy * u - py;
  return Math.sqrt(ex * ex + ey * ey);
}

/** Distance between two lines. */
function betweenLines(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
) {
  const ux = bx - ax;
  const uy = by - ay;
  const vx = dx - cx;
  const vy = dy - cy;
  const s1 = ux * (cy - ay) - uy * (cx - ax);
  const s2 = ux * (dy - ay) - uy * (dx - ax);
  if (s1 * s2 < 0) {
    const t1 = vx * (ay - cy) - vy * (ax - cx);
    const t2 = vx * (by - cy) - vy * (bx - cx);
    if (t1 * t2 < 0) return 0;
  }
  let d = toLine(ax, ay, cx, cy, dx, dy);
  let e = toLine(bx, by, cx, cy, dx, dy);
  if (e < d) d = e;
  e = toLine(cx, cy, ax, ay, bx, by);
  if (e < d) d = e;
  if (vx !== 0 || vy !== 0) {
    e = toLine(dx, dy, ax, ay, bx, by);
    if (e < d) d = e;
  }
  return d;
}

/** Gap between the edges of two pieces, below 0 where they overlap. */
const betweenPieces = (p: ArenaPiece, q: ArenaPiece) =>
  betweenLines(p.ax, p.ay, p.bx, p.by, q.ax, q.ay, q.bx, q.by) - p.r - q.r;

/** The twins of a piece on the other parts of the field, itself first. */
function twinsOf(p: ArenaPiece, W: number, H: number, how: ArenaSymmetry): ArenaPiece[] {
  if (how === 'none') return [p];
  const turn = (fx: boolean, fy: boolean): ArenaPiece => ({
    kind: p.kind,
    ax: fx ? W - p.ax : p.ax,
    ay: fy ? H - p.ay : p.ay,
    bx: fx ? W - p.bx : p.bx,
    by: fy ? H - p.by : p.by,
    r: p.r,
  });
  const same = (a: ArenaPiece, b: ArenaPiece) =>
    (a.ax === b.ax && a.ay === b.ay && a.bx === b.bx && a.by === b.by) ||
    (a.ax === b.bx && a.ay === b.by && a.bx === b.ax && a.by === b.ay);
  const all =
    how === 'half-turn'
      ? [turn(true, true)]
      : how === 'left-right'
        ? [turn(true, false)]
        : [turn(true, false), turn(false, true), turn(true, true)];
  const out = [p];
  for (const q of all) if (!out.some((o) => same(o, q))) out.push(q);
  return out;
}

/** Corners of a piece's outline, for `reachFrom`. */
function outlineOf(p: ArenaPiece): Point[] {
  const dx = p.bx - p.ax;
  const dy = p.by - p.ay;
  const l = len(dx, dy);
  const ux = l > 0 ? dx / l : 1;
  const uy = l > 0 ? dy / l : 0;
  const out: Point[] = [];
  const half: Point[] = [
    [0, 1],
    [Math.SQRT1_2, Math.SQRT1_2],
    [1, 0],
    [Math.SQRT1_2, -Math.SQRT1_2],
    [0, -1],
  ];
  for (const [f, s] of half)
    out.push([p.bx + (ux * f - uy * s) * p.r, p.by + (uy * f + ux * s) * p.r]);
  for (const [f, s] of half)
    out.push([p.ax - (ux * f - uy * s) * p.r, p.ay - (uy * f + ux * s) * p.r]);
  return out;
}

interface Setup {
  W: number;
  H: number;
  R: number;
  traits: Record<ArenaKind, ArenaTrait>;
}

function build(seed: number, style: string, pieces: readonly ArenaPiece[], o: Setup): ArenaMap {
  const { W, H, R, traits } = o;
  const solids = pieces.filter((p) => !isGround(p.kind));
  const grounds = pieces.filter((p) => isGround(p.kind));
  const tall = (p: ArenaPiece) => !!traits[p.kind]?.tall;
  const paceOf = (p: ArenaPiece) => traits[p.kind]?.pace ?? 1;
  const box = (list: ArenaPiece[]) => {
    const b = new Float64Array(list.length * 4);
    list.forEach((p, i) => {
      b[i * 4] = Math.min(p.ax, p.bx) - p.r;
      b[i * 4 + 1] = Math.min(p.ay, p.by) - p.r;
      b[i * 4 + 2] = Math.max(p.ax, p.bx) + p.r;
      b[i * 4 + 3] = Math.max(p.ay, p.by) + p.r;
    });
    return b;
  };
  const S = box(solids);
  const G = box(grounds);
  const high = solids.map(tall);
  const n = solids.length;
  const slack = R * 0.8;

  const off = (p: ArenaPiece, x: number, y: number) => toLine(x, y, p.ax, p.ay, p.bx, p.by) - p.r;

  const room = (x: number, y: number) => {
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const k = i * 4;
      if (x < S[k] - best || x > S[k + 2] + best || y < S[k + 1] - best || y > S[k + 3] + best)
        continue;
      const d = off(solids[i], x, y);
      if (d < best) best = d;
    }
    return best;
  };

  const push = (b: SportSpot & { vx?: number; vy?: number }, r = R) => {
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        const k = i * 4;
        if (b.x < S[k] - r || b.x > S[k + 2] + r || b.y < S[k + 1] - r || b.y > S[k + 3] + r)
          continue;
        const p = solids[i];
        const ux = p.bx - p.ax;
        const uy = p.by - p.ay;
        const l2 = ux * ux + uy * uy;
        const u = l2 > 0 ? clampTo(((b.x - p.ax) * ux + (b.y - p.ay) * uy) / l2, 0, 1) : 0;
        const cx = p.ax + ux * u;
        const cy = p.ay + uy * u;
        let dx = b.x - cx;
        let dy = b.y - cy;
        const least = p.r + r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= least * least - 1e-6) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-6) {
          // On the spine: leave sideways, toward the middle of the field.
          const l = Math.sqrt(l2);
          dx = l > 0 ? -uy / l : 1;
          dy = l > 0 ? ux / l : 0;
          if (dx * (W / 2 - cx) + dy * (H / 2 - cy) < 0) {
            dx = -dx;
            dy = -dy;
          }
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
        hit = moved = true;
      }
      if (!moved) break;
    }
    return hit;
  };

  const fence = (b: SportSpot, r: number) => {
    b.x = clampTo(b.x, r, W - r);
    b.y = clampTo(b.y, r, H - r);
  };

  const free = (ax: number, ay: number, bx: number, by: number, r: number, only: boolean) => {
    const lo = Math.min(ax, bx) - r;
    const hi = Math.max(ax, bx) + r;
    const top = Math.min(ay, by) - r;
    const bottom = Math.max(ay, by) + r;
    for (let i = 0; i < n; i++) {
      const k = i * 4;
      if (S[k + 2] < lo || S[k] > hi || S[k + 3] < top || S[k + 1] > bottom) continue;
      if (only && !high[i]) continue;
      const p = solids[i];
      const d = betweenLines(ax, ay, bx, by, p.ax, p.ay, p.bx, p.by) - p.r;
      if (d >= r) continue;
      // A line that starts or ends against an obstacle only has to keep from cutting in.
      if (d > 0) {
        const ends = Math.min(off(p, ax, ay), off(p, bx, by));
        if (ends < r && d >= ends - R * 0.15) continue;
      }
      return false;
    }
    return true;
  };
  const clear = (ax: number, ay: number, bx: number, by: number, r = slack) =>
    free(ax, ay, bx, by, r, false);
  const sight = (a: SportSpot, b: SportSpot, r = 0) => free(a.x, a.y, b.x, b.y, r, true);

  const cast = (a: SportSpot, b: SportSpot, r = 0, low = false) => {
    const l = len(b.x - a.x, b.y - a.y);
    if (l === 0 || free(a.x, a.y, b.x, b.y, r, !low)) return 1;
    // Halves the stretch to find where it first meets something.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 12; i++) {
      const m = (lo + hi) / 2;
      if (free(a.x, a.y, a.x + (b.x - a.x) * m, a.y + (b.y - a.y) * m, r, !low)) lo = m;
      else hi = m;
    }
    return lo;
  };

  const under = (x: number, y: number) => {
    for (let i = grounds.length - 1; i >= 0; i--) {
      const k = i * 4;
      if (x < G[k] || x > G[k + 2] || y < G[k + 1] || y > G[k + 3]) continue;
      if (off(grounds[i], x, y) < 0) return grounds[i];
    }
    return null;
  };
  const pace = (x: number, y: number) => {
    const g = grounds.length ? under(x, y) : null;
    return g ? paceOf(g) : 1;
  };

  // Ground that changes the cost of a way.
  const slow = grounds.filter((g) => paceOf(g) !== 1);
  const B = box(slow);
  const drag = slow.map((g) => 1 / Math.max(0.1, paceOf(g)) - 1);
  const muddy = drag.some((d) => d > 0);
  /** The least a way can cost for each unit of its length. */
  const least = Math.min(1, ...drag.map((d) => 1 + d));
  /** Extra length that the ground adds to the way from a to b. */
  const extra = (ax: number, ay: number, bx: number, by: number, l: number) => {
    let sum = 0;
    const lo = Math.min(ax, bx);
    const hi = Math.max(ax, bx);
    const top = Math.min(ay, by);
    const bottom = Math.max(ay, by);
    for (let i = 0; i < slow.length; i++) {
      const k = i * 4;
      if (B[k + 2] < lo || B[k] > hi || B[k + 3] < top || B[k + 1] > bottom) continue;
      const g = slow[i];
      const d = betweenLines(ax, ay, bx, by, g.ax, g.ay, g.bx, g.by);
      if (d >= g.r) continue;
      // How much of the way lies inside, from a few samples over the stretch near it.
      const ux = (bx - ax) / (l || 1);
      const uy = (by - ay) / (l || 1);
      const s0 = (g.ax - ax) * ux + (g.ay - ay) * uy;
      const s1 = (g.bx - ax) * ux + (g.by - ay) * uy;
      const from = Math.max(0, Math.min(s0, s1) - g.r);
      const to = Math.min(l, Math.max(s0, s1) + g.r);
      if (to <= from) continue;
      let inside = 0;
      for (let j = 0; j < 4; j++) {
        const s = from + ((to - from) * (j + 0.5)) / 4;
        if (off(g, ax + ux * s, ay + uy * s) < 0) inside++;
      }
      sum += ((to - from) * inside * drag[i]) / 4;
    }
    return sum;
  };

  // Waypoints around obstacles, with the shortest ways between them.
  let nodes: SportSpot[] | null = null;
  let NX = new Float64Array(0);
  let NY = new Float64Array(0);
  let FAR = new Float64Array(0);
  let HOP = new Int16Array(0);
  let N = 0;

  const graph = () => {
    if (nodes) return nodes;
    const list: SportSpot[] = [];
    const add = (x: number, y: number, need: number) => {
      if (x < R || y < R || x > W - R || y > H - R) return;
      if (room(x, y) < need) return;
      for (const q of list) if (len(q.x - x, q.y - y) < R) return;
      list.push({ x, y });
    };
    const ring = (p: ArenaPiece, out: number, need: number, most: boolean) => {
      const dx = p.bx - p.ax;
      const dy = p.by - p.ay;
      const l = len(dx, dy);
      const ux = l > 0 ? dx / l : 1;
      const uy = l > 0 ? dy / l : 0;
      // Each end gets points far enough out that the line between neighbors clears it.
      const ends = l === 0 ? (most ? SIX : FOUR) : most ? THREE : TWO;
      const inner = l === 0 ? (most ? 0.866 : Math.SQRT1_2) : most ? 0.86 : Math.SQRT1_2;
      const d = Math.max(p.r + out, (p.r + need) / inner);
      const caps =
        l === 0
          ? [[p.ax, p.ay, 1]]
          : [
              [p.bx, p.by, 1],
              [p.ax, p.ay, -1],
            ];
      for (const [cx, cy, k] of caps)
        for (const [f, s] of ends)
          add(cx + (ux * f - uy * s) * d * k, cy + (uy * f + ux * s) * d * k, need);
    };
    const out = R * 1.5;
    for (const p of solids) ring(p, out, R * 1.05, p.r > R * 1.4);
    // Where two obstacles leave a narrow way, its middle is a sure waypoint.
    for (let i = 0; i < n; i++) {
      const p = solids[i];
      for (const [x, y] of [
        [p.ax, p.ay],
        [p.bx, p.by],
      ]) {
        const edges: Point[] = [
          [0, y],
          [W, y],
          [x, 0],
          [x, H],
        ];
        for (const [ex, ey] of edges) {
          const g = len(ex - x, ey - y) - p.r;
          if (g > R * 2 && g < R * 7) {
            const t = (p.r + g / 2) / (g + p.r);
            add(x + (ex - x) * t, y + (ey - y) * t, R);
          }
        }
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          const q = solids[j];
          const vx = q.bx - q.ax;
          const vy = q.by - q.ay;
          const l2 = vx * vx + vy * vy;
          const u = l2 > 0 ? clampTo(((x - q.ax) * vx + (y - q.ay) * vy) / l2, 0, 1) : 0;
          const qx = q.ax + vx * u;
          const qy = q.ay + vy * u;
          const c = len(qx - x, qy - y);
          const g = c - p.r - q.r;
          if (g > R * 2 && g < R * 7) {
            const t = (p.r + g / 2) / c;
            add(x + (qx - x) * t, y + (qy - y) * t, R);
          }
        }
      }
    }
    for (let i = 0; i < slow.length; i++) if (drag[i] > 0) ring(slow[i], R * 0.5, R, false);

    N = list.length;
    NX = new Float64Array(N);
    NY = new Float64Array(N);
    list.forEach((p, i) => {
      NX[i] = p.x;
      NY[i] = p.y;
    });
    FAR = new Float64Array(N * N).fill(Infinity);
    HOP = new Int16Array(N * N).fill(-1);
    for (let i = 0; i < N; i++) {
      FAR[i * N + i] = 0;
      HOP[i * N + i] = i;
      for (let j = i + 1; j < N; j++) {
        if (!clear(NX[i], NY[i], NX[j], NY[j])) continue;
        const l = len(NX[j] - NX[i], NY[j] - NY[i]);
        const c = slow.length ? l + extra(NX[i], NY[i], NX[j], NY[j], l) : l;
        FAR[i * N + j] = FAR[j * N + i] = c;
        HOP[i * N + j] = j;
        HOP[j * N + i] = i;
      }
    }
    for (let k = 0; k < N; k++) {
      const kr = k * N;
      for (let i = 0; i < N; i++) {
        const ir = i * N;
        const ik = FAR[ir + k];
        if (ik === Infinity || i === k) continue;
        const h = HOP[ir + k];
        for (let j = 0; j < N; j++) {
          const d = ik + FAR[kr + j];
          if (d < FAR[ir + j]) {
            FAR[ir + j] = d;
            HOP[ir + j] = h;
          }
        }
      }
    }
    nodes = list;
    return list;
  };

  const stand = (x: number, y: number, r = R + 2): SportSpot => {
    const s = { x, y };
    fence(s, r);
    if (!push(s, r)) return s;
    fence(s, r);
    if (room(s.x, s.y) >= r - 0.5) return s;
    // Wedged between obstacles or against an edge: look outward for room.
    const ox = clampTo(x, r, W - r);
    const oy = clampTo(y, r, H - r);
    for (let d = R * 0.5; d < Math.max(W, H); d += R * 0.5)
      for (const [ux, uy] of RING) {
        const px = ox + ux * d;
        const py = oy + uy * d;
        if (px < r || py < r || px > W - r || py > H - r) continue;
        if (room(px, py) >= r) return { x: px, y: py };
      }
    return s;
  };

  // Scratch space for one search.
  let seenA = new Int16Array(0);
  let goneA = new Float64Array(0);
  let seenB = new Int16Array(0);
  let leftB = new Float64Array(0);
  let first = -1;
  let last = -1;

  /** Finds the best way through the waypoints. Returns its cost and sets `first` and `last`. */
  const search = (ax: number, ay: number, bx: number, by: number, limit: number) => {
    graph();
    if (seenA.length < N) {
      seenA = new Int16Array(N);
      goneA = new Float64Array(N);
      seenB = new Int16Array(N);
      leftB = new Float64Array(N);
    }
    first = last = -1;
    let best = limit;
    let na = 0;
    let nb = 0;
    // Try the most promising waypoints first, so the rest can be passed over.
    let lead = -1;
    let low = Infinity;
    for (let i = 0; i < N; i++) {
      const ga = len(NX[i] - ax, NY[i] - ay);
      const gb = len(NX[i] - bx, NY[i] - by);
      goneA[i] = ga;
      leftB[i] = gb;
      if (ga + gb < low) {
        low = ga + gb;
        lead = i;
      }
    }
    const reach = (i: number, x: number, y: number) => clear(x, y, NX[i], NY[i]);
    const costA = (i: number) =>
      slow.length ? goneA[i] + extra(ax, ay, NX[i], NY[i], goneA[i]) : goneA[i];
    const costB = (i: number) =>
      slow.length ? leftB[i] + extra(NX[i], NY[i], bx, by, leftB[i]) : leftB[i];
    if (lead >= 0 && reach(lead, ax, ay) && reach(lead, bx, by)) {
      const c = costA(lead) + costB(lead);
      if (slow.length === 0) {
        first = last = lead;
        return c;
      }
      if (c < best) {
        best = c;
        first = last = lead;
      }
    } else if (best === Infinity) {
      // A first guess through the waypoint nearest each end bounds the search.
      let i = nearest(goneA);
      let j = nearest(leftB);
      if (i >= 0 && j >= 0 && !reach(i, ax, ay)) i = -1;
      if (i >= 0 && j >= 0 && !reach(j, bx, by)) j = -1;
      if (i >= 0 && j >= 0) {
        const c = costA(i) + FAR[i * N + j] + costB(j);
        if (c < best) {
          best = c;
          first = i;
          last = j;
        }
      }
    }
    const bound = best;
    for (let i = 0; i < N; i++) {
      if ((goneA[i] + leftB[i]) * least > bound) continue;
      if (reach(i, bx, by)) {
        seenB[nb++] = i;
        leftB[i] = costB(i);
      }
      if (reach(i, ax, ay)) {
        seenA[na++] = i;
        goneA[i] = costA(i);
      }
    }
    for (let a = 0; a < na; a++) {
      const i = seenA[a];
      const ga = goneA[i];
      if (ga > best) continue;
      const row = i * N;
      for (let b = 0; b < nb; b++) {
        const j = seenB[b];
        const d = ga + FAR[row + j] + leftB[j];
        if (d < best || (d === best && first >= 0 && (i < first || (i === first && j < last)))) {
          best = d;
          first = i;
          last = j;
        }
      }
    }
    return best;
  };

  /** The waypoint with the least distance in `far`. */
  const nearest = (far: Float64Array) => {
    let best = -1;
    let low = Infinity;
    for (let i = 0; i < N; i++) {
      const d = far[i];
      if (d < low) {
        low = d;
        best = i;
      }
    }
    return best;
  };

  /** Plans a way and returns its cost. `first` is -1 for a straight one. */
  const plan = (a: SportSpot, b: SportSpot) => {
    const direct = len(b.x - a.x, b.y - a.y);
    first = last = -1;
    if (clear(a.x, a.y, b.x, b.y)) {
      if (!muddy) return direct;
      const more = extra(a.x, a.y, b.x, b.y, direct);
      if (more < R * 1.5) return direct + more;
      return search(a.x, a.y, b.x, b.y, direct + more);
    }
    const found = search(a.x, a.y, b.x, b.y, Infinity);
    if (first >= 0 || N === 0) return first >= 0 ? found : direct;
    // Squeezed against something: join the waypoints from the nearest one.
    let i = nearest(goneA);
    let j = nearest(leftB);
    let best = Infinity;
    for (let k = 0; k < N; k++) {
      const d = goneA[k] + FAR[k * N + j];
      if (d < best && clear(a.x, a.y, NX[k], NY[k], R * 0.4)) {
        best = d;
        i = k;
      }
    }
    best = Infinity;
    for (let k = 0; k < N; k++) {
      const d = leftB[k] + FAR[i * N + k];
      if (d < best && clear(b.x, b.y, NX[k], NY[k], R * 0.4)) {
        best = d;
        j = k;
      }
    }
    const d = goneA[i] + FAR[i * N + j] + leftB[j];
    if (d === Infinity) return direct;
    first = i;
    last = j;
    return d;
  };

  const goal = (b: SportSpot) =>
    b.x < R || b.y < R || b.x > W - R || b.y > H - R || room(b.x, b.y) < slack
      ? stand(b.x, b.y, R)
      : b;

  const route = (a: SportSpot, to: SportSpot): ArenaRoute => {
    const b = goal(to);
    const far = plan(a, b);
    if (first < 0) return { x: b.x, y: b.y, far };
    let k = first;
    // Step past a waypoint underfoot.
    while (len(NX[k] - a.x, NY[k] - a.y) < R * 0.7) {
      if (k === last) return { x: b.x, y: b.y, far };
      k = HOP[k * N + last];
    }
    return { x: NX[k], y: NY[k], far };
  };

  const path = (a: SportSpot, to: SportSpot) => {
    const b = goal(to);
    plan(a, b);
    const out: SportSpot[] = [{ x: a.x, y: a.y }];
    if (first >= 0)
      for (let k = first; ; k = HOP[k * N + last]) {
        out.push({ x: NX[k], y: NY[k] });
        if (k === last) break;
      }
    out.push({ x: b.x, y: b.y });
    return out;
  };

  const openings = (x: number, deep = 0) => {
    const out: ArenaOpening[] = [];
    const step = Math.max(4, R / 4);
    let from = -1;
    const close = (to: number) => {
      if (from < 0) return;
      // `from` and `to` bound where a runner's middle may be.
      const width = to - from + R * 2;
      if (to - from >= R * 0.5) out.push({ x, y: (from + to) / 2, from, to, width });
      from = -1;
    };
    let prev = R;
    for (let y = R; y <= H - R + 1e-6; y += step) {
      const ok =
        deep > 0
          ? free(x - deep, y, x + deep, y, R, false) &&
            room(x - deep, y) >= R &&
            room(x + deep, y) >= R
          : room(x, y) >= R;
      if (ok && from < 0) from = y;
      else if (!ok) close(prev);
      prev = y;
    }
    close(prev);
    return out;
  };

  const shelter = (from: SportSpot, threat: SportSpot, within = R * 15) => {
    graph();
    let best: SportSpot | null = null;
    let low = within;
    for (let i = 0; i < N; i++) {
      const d = len(NX[i] - from.x, NY[i] - from.y);
      if (d >= low) continue;
      const s = { x: NX[i], y: NY[i] };
      if (sight(threat, s, R * 0.5)) continue;
      best = s;
      low = d;
    }
    return best;
  };

  const spread = (count: number, random?: Random) => {
    const cells: Point[] = [];
    const step = R * 2;
    for (let x = step; x <= W - step; x += step)
      for (let y = step; y <= H - step; y += step) if (room(x, y) >= R * 1.5) cells.push([x, y]);
    if (!cells.length || count <= 0) return [];
    const r = random ?? chance(STREAM, 0, 0, seed + 1);
    const [p] = scatter(r, 1, { from: cells, gap: 0 });
    const out: Point[] = [p];
    const away = cells.map((c) => len(c[0] - p[0], c[1] - p[1]));
    while (out.length < count) {
      let pick = 0;
      for (let i = 1; i < cells.length; i++) if (away[i] > away[pick]) pick = i;
      if (away[pick] <= 0) break;
      const c = cells[pick];
      out.push(c);
      for (let i = 0; i < cells.length; i++)
        away[i] = Math.min(away[i], len(cells[i][0] - c[0], cells[i][1] - c[1]));
    }
    return out.map(([x, y]) => ({ x, y }));
  };

  const joined = () => {
    if (!n) return true;
    const start = stand(W / 2, H / 2, R * 1.2);
    const got = reachFrom(
      {
        outline: [
          [0, 0],
          [W, 0],
          [W, H],
          [0, H],
        ],
        blocks: solids.map(outlineOf),
        radius: R,
        cell: R,
      },
      [start.x, start.y],
    );
    return got.share >= 0.999;
  };

  return {
    seed,
    style,
    width: W,
    height: H,
    radius: R,
    solids,
    grounds,
    tall,
    room,
    push,
    stand,
    clear,
    sight,
    cast,
    route,
    path,
    under,
    pace,
    openings,
    shelter,
    spread,
    joined,
  };
}

const RING: Point[] = [
  [1, 0],
  [Math.SQRT1_2, Math.SQRT1_2],
  [0, 1],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-1, 0],
  [-Math.SQRT1_2, -Math.SQRT1_2],
  [0, -1],
  [Math.SQRT1_2, -Math.SQRT1_2],
];
const TWO: Point[] = [
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
];
const FOUR: Point[] = [...TWO, [-Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2]];
const THREE: Point[] = [
  [0.35, 1],
  [1.05, 0],
  [0.35, -1],
];
const SIX: Point[] = [
  [1, 0],
  [0.5, 0.866],
  [-0.5, 0.866],
  [-1, 0],
  [-0.5, -0.866],
  [0.5, -0.866],
];
const STREAM = '6d1f'.repeat(16);
/** Styles a number can name. */
const SLOTS = 16;
const SEEDS = 1 << 24;

/**
 * Terrain for a real-time arena, the same for both sides and fully reachable.
 * Create it once at the top of a file, keep `maps.draw(random)` in state, and
 * read `maps.of(s.map)` in `tick`, bots, and the view.
 */
export function arenaMaps(o: ArenaMapOptions): ArenaMaps {
  const W = o.court.width;
  const H = o.court.height;
  const R = o.radius ?? 20;
  const how = o.symmetry ?? 'half-turn';
  const traits = { ...TRAITS };
  for (const k of Object.keys(o.traits ?? {}) as ArenaKind[])
    traits[k] = { ...TRAITS[k], ...o.traits![k] };
  const setup: Setup = { W, H, R, traits };
  const names = Object.keys(o.fixed ?? {});
  const twin = (p: ArenaPiece) => twinsOf(p, W, H, how);
  const layout: ArenaLayout = {
    W,
    H,
    R,
    gap: Math.max(R * 2.5, o.gap ?? R * 4.5),
    keep: (o.keep ?? []).flatMap((k) =>
      twin({ kind: 'rock', ax: k.x, ay: k.y, bx: k.x, by: k.y, r: k.r }),
    ),
    how,
    twin,
    apart: betweenPieces,
    solids: o.solids?.length ? o.solids : ['hedge', 'wall', 'rock', 'tree', 'water'],
    grounds: o.grounds ?? ['mud', 'track', 'spring'],
    cover: clampTo(o.cover ?? 0.5, 0, 1),
  };
  const can = (s: ArenaStyle) => s !== 'river' || layout.solids.includes('water');
  const asked = (o.styles ?? []).filter(can);
  const styles = asked.length ? asked : ARENA_STYLES.filter(can);
  const ways = o.ways ?? 2;
  const made = new Map<number, ArenaMap>();
  let last: ArenaMap | null = null;

  const make = (seed: number): ArenaMap => {
    if (seed < 0) {
      const name = names[-seed - 1] ?? names[0];
      return build(seed, name ?? 'open', (o.fixed?.[name] ?? []).flatMap(twin), setup);
    }
    const random = chance(STREAM, 0, 0, seed);
    const chosen = ARENA_STYLES[(seed % SLOTS) - 1];
    const style = chosen && can(chosen) ? chosen : random.pick(styles);
    return generate<ArenaMap>(random, {
      tries: 6,
      make: (r, attempt) => {
        const pieces = layArena(r, layout, style, attempt);
        return pieces && build(seed, style, pieces, setup);
      },
      playable: (m) => {
        for (const q of m.solids) {
          const x = (q.ax + q.bx) / 2;
          if ((x <= W / 2 || how === 'none') && m.openings(x).length < ways) return false;
        }
        return m.joined() && (!o.playable || o.playable(m));
      },
      fallback: () => build(seed, 'open', [], setup),
    });
  };

  return {
    draw(random, choice) {
      if (choice !== undefined && names.includes(choice)) return -1 - names.indexOf(choice);
      const slot = ARENA_STYLES.indexOf(choice as ArenaStyle) + 1;
      return random.int(1, SEEDS) * SLOTS + slot;
    },
    fixed: (name) => -1 - Math.max(0, names.indexOf(name)),
    of(seed) {
      if (last && last.seed === seed) return last;
      if (!Number.isInteger(seed) || seed >= (SEEDS + 1) * SLOTS) seed = -1;
      let m = made.get(seed);
      if (!m) {
        m = make(seed);
        if (made.size >= 8) made.delete(made.keys().next().value!);
        made.set(seed, m);
      }
      last = m;
      return m;
    },
  };
}
