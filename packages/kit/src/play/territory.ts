// Seeded maps of irregular territories grouped into regions, with coasts,
// mountains, rivers, narrow passes, and crossings over the sea. Built on the
// helpers in generate.ts, with the same exactly rounded arithmetic.
import type { Random } from '../api';
import { type FloodBoard, flood, routes } from './flood';
import { distanceToPath, generate, randomLoop, scatter } from './generate';
import type { Symmetry } from './landforms';
import { inPolygon, type Point } from './physics';
import { namer } from './placenames';

/**
 * The lay of the land. `mainland` is one continent with bays and a
 * peninsula, `isthmus` joins landmasses by narrow necks, `islands` scatters
 * them across the sea, and `ring` curves around an inner sea.
 */
export type LandShape = 'mainland' | 'isthmus' | 'islands' | 'ring';

/** What covers a territory. */
export type TerritoryTerrain = 'plain' | 'mountain';

/** What lies between two joined territories. */
export type TerritoryBorderKind = 'open' | 'river' | 'sea';

/** One area of a `TerritoryMap`. */
export interface Territory {
  /** An invented place name. */
  name: string;
  /** The middle of the territory, where a piece or label fits. */
  at: Point;
  /** Index into the map's `regions`. */
  region: number;
  terrain: TerritoryTerrain;
  /** Whether it touches the sea. */
  coast: boolean;
  /** Whether it is a narrow pass between two parts of the map. */
  pass: boolean;
  /** Whether it is one of a few well-spread harbors on the coast. */
  harbor: boolean;
  /** Its outline as indices into the map's `corners`. */
  outline: number[];
}

/** A way from territory `a` to territory `b` and back. */
export interface TerritoryBorder {
  a: number;
  b: number;
  kind: TerritoryBorderKind;
}

/** A group of territories that lie together. */
export interface TerritoryRegion {
  name: string;
  territories: number[];
}

/** A generated map as plain data, to keep in state. Read it with `territoryGraph`. */
export interface TerritoryMap {
  shape: LandShape;
  width: number;
  height: number;
  territories: Territory[];
  borders: TerritoryBorder[];
  regions: TerritoryRegion[];
  /** Corners that territories share, x and y in turn. */
  corners: number[];
  /**
   * On a symmetric map, the territory that matches each one in the other half.
   * `territoryGraph(map).symmetry` reads it.
   */
  twins?: number[];
  /** On a symmetric map, the territories of its lower half. */
  half?: number[];
}

/** What kind of map `territoryMap` makes. */
export interface TerritoryOptions {
  /** How many territories, from 6 to 48. Defaults to 20. */
  count?: number;
  /** How many regions. Defaults to one for every four or five territories. */
  regions?: number;
  /** The lay of the land, or several to choose among. Defaults to any. */
  shape?: LandShape | readonly LandShape[];
  /** Width over height to aim for. Defaults to 1.4. The frame hugs the land. */
  aspect?: number;
  /** Share of territories that are mountains, from 0 to 0.6. Defaults to 0.2. */
  mountains?: number;
  /** How many rivers. Defaults to one for every eight territories. */
  rivers?: number;
  /** Extra crossings over the sea beyond those needed to join every island. Defaults to 2. */
  crossings?: number;
  /** How many harbors, spread along the coasts. Defaults to one for every six territories. */
  harbors?: number;
  /** Names for the regions, used in order. Invented names fill in. */
  names?: readonly string[];
  /** Whether to mark narrow passes. Defaults to true. */
  passes?: boolean;
  /**
   * Makes two matching halves for a fair duel, one the other after half a
   * turn. Terrain, rivers, passes, harbors, crossings, and regions come in
   * pairs, so an odd `count`, `regions`, `rivers`, `harbors`, or `crossings`
   * rounds up to the next even number: `rivers: 3` asks for four. Counts are
   * for the whole map. Each region lies within one half, except that
   * `regions: 1` makes one region of the whole map.
   */
  symmetry?: 'half-turn';
  /**
   * With `symmetry`, the fewest borders between the two halves, by land or
   * sea. Crossings over the sea make up any shortfall, even with
   * `crossings: 0`. At most one for every two territories. Defaults to 1.
   */
  front?: number;
  /**
   * With `symmetry`, the fewest borders by land between the two halves, open
   * or across a river. The halves then always touch, on islands too, and no
   * crossings are added for it. At most one for every four territories,
   * rounded up. Defaults to 0.
   */
  landFront?: number;
}

const SHAPES: LandShape[] = ['mainland', 'isthmus', 'islands', 'ring'];
/** Distance between neighboring middles. */
const SPAN = 100;
const ROW = 0.866;

const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
const gap = (a: Point, b: Point) => len(a[0] - b[0], a[1] - b[1]);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const whole = (v: number | undefined, usual: number, lo: number, hi: number) =>
  clamp(Math.round(Number.isFinite(v) ? v! : usual), lo, hi);

/** Cheap chance for the many small choices of one map. */
function dice(seed: number) {
  let s = seed | 0 || 1;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return next;
}
type Dice = () => number;
const roll = (d: Dice, n: number) => Math.floor(d() * n);

// The mesh

interface Mesh {
  size: number;
  at: Point[];
  /** Six neighbors clockwise from the east, or -1. */
  near: number[][];
  inner: boolean[];
  board: FloodBoard;
  w: number;
  h: number;
}

function mesh(cols: number, rows: number, d: Dice, rough: number): Mesh {
  const size = cols * rows;
  const at: Point[] = [];
  const near: number[][] = [];
  const inner: boolean[] = [];
  // A few broad swells stretch some parts and squeeze others.
  const swells = [0, 1, 2].map(() => [
    d() * cols,
    d() * rows * ROW,
    (d() < 0.5 ? -1 : 1) * (0.5 + d() * 0.5) * rough,
    1.5 + d() * 2,
  ]);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const odd = r & 1;
      let x = c + odd * 0.5;
      let y = r * ROW;
      let mx = 0;
      let my = 0;
      for (const [sx, sy, k, rad] of swells) {
        const dx = x - sx;
        const dy = y - sy;
        const f = (k * 0.5) / (1 + (dx * dx + dy * dy) / (rad * rad));
        mx += dx * f;
        my += dy * f;
      }
      x += mx + (d() - 0.5) * 0.5 * rough;
      y += my + (d() - 0.5) * 0.5 * rough;
      at.push([x, y]);
      const o = odd ? 1 : 0;
      const steps = [
        [c + 1, r],
        [c + o, r + 1],
        [c + o - 1, r + 1],
        [c - 1, r],
        [c + o - 1, r - 1],
        [c + o, r - 1],
      ];
      near.push(
        steps.map(([i, j]) => (i < 0 || j < 0 || i >= cols || j >= rows ? -1 : j * cols + i)),
      );
      inner.push(c > 0 && r > 0 && c < cols - 1 && r < rows - 1);
    }
  const lists = near.map((n) => n.filter((j) => j >= 0));
  return {
    size,
    at,
    near,
    inner,
    board: { size, neighbors: (i) => lists[i] },
    w: cols,
    h: rows * ROW,
  };
}

// Land

interface Lobe {
  seed: number;
  want: number;
  /** Lobes of one group grow together. Others keep water between them. */
  group: number;
}

interface Plan {
  lobes: Lobe[];
  /** Pairs of groups joined by a neck of land. */
  necks: [number, number][];
  /** Cells kept as water. */
  wet?: (i: number) => boolean;
}

const DIRS: Point[] = [
  [1, 0],
  [0.866, 0.5],
  [0.5, 0.866],
  [0, 1],
  [-0.5, 0.866],
  [-0.866, 0.5],
  [-1, 0],
  [-0.866, -0.5],
  [-0.5, -0.866],
  [0, -1],
  [0.5, -0.866],
  [0.866, -0.5],
];

function cellNear(m: Mesh, p: Point) {
  let best = -1;
  let low = Infinity;
  for (let i = 0; i < m.size; i++) {
    if (!m.inner[i]) continue;
    const g = gap(m.at[i], p);
    if (g < low) {
      low = g;
      best = i;
    }
  }
  return best;
}

/** Splits `total` in proportion to `weights`, at least one each. */
function shares(total: number, weights: readonly number[]): number[] {
  let sum = 0;
  for (const w of weights) sum += w;
  const out = weights.map((w) => Math.max(1, Math.floor((total * w) / sum)));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = weights
    .map((_, i) => i)
    .sort((a, b) => (total * weights[b]) / sum - out[b] - ((total * weights[a]) / sum - out[a]));
  for (let i = 0; left > 0; i = (i + 1) % out.length, left--) out[order[i]]++;
  for (let i = 0; left < 0; i = (i + 1) % out.length) {
    const k = order[out.length - 1 - i];
    if (out[k] > 1) {
      out[k]--;
      left++;
    }
  }
  return out;
}

const radius = (n: number) => Math.sqrt(n / 3.3);

function planFor(
  shape: LandShape,
  m: Mesh,
  count: number,
  random: Random,
  d: Dice,
  loose: boolean,
): Plan {
  const cx = m.w / 2;
  const cy = m.h / 2;
  const jitter = (k: number) => (d() - 0.5) * k;
  const flip = d() < 0.5 ? 1 : -1;
  const tilt = d() < 0.5 ? 1 : -1;
  const lobe = (x: number, y: number, want: number, group: number): Lobe => ({
    seed: cellNear(m, [x, y]),
    want,
    group,
  });
  const chain = (k: number) =>
    Array.from({ length: k - 1 }, (_, i): [number, number] => [i, i + 1]);
  const uneven = (k: number) => Array.from({ length: k }, () => 0.75 + d() * 0.5);

  if (shape === 'mainland' && loose) {
    return { lobes: [lobe(cx, cy, count, 0)], necks: [] };
  }
  if (shape === 'mainland') {
    const tip = count >= 10 ? Math.max(2, Math.round(count * 0.17)) : 0;
    const body = count - tip - (tip ? 1 : 0);
    const parts = shares(body, [1.3, 1, 0.8]);
    const r = radius(body);
    const ox = cx - flip * (tip ? 1.6 : 0);
    const lobes = [
      lobe(ox, cy + jitter(0.5), parts[0], 0),
      lobe(ox - flip * r * 0.9, cy + tilt * r * 0.4, parts[1], 0),
      lobe(ox + flip * r * 0.5, cy - tilt * r * 0.6, parts[2], 0),
    ];
    // A bay bites into one side.
    const bay: Point = [ox + flip * r * 0.2, cy + tilt * r * 1.05];
    const wet = (i: number) => gap(m.at[i], bay) < r * 0.45;
    if (!tip) return { lobes, necks: [], wet };
    lobes.push(lobe(ox + flip * (r + 2.3), cy + tilt * r * (0.1 + d() * 0.4), tip, 1));
    return { lobes, necks: [[0, 1]], wet };
  }

  if (shape === 'ring') {
    // Lobes curve around an inner sea, open on one side.
    const k = count < 10 ? 2 : count < 14 ? 3 : count < 32 ? 4 : 5;
    const parts = shares(count - (k - 1), uneven(k));
    // Neighboring lobes sit close enough for a short neck to join them.
    const step = k === 2 ? 4 : k === 5 ? 2 : 3;
    const r = (2 * radius(count / k) + 0.8) / [0, 0, 1, Math.SQRT2, 1.732][step];
    const loop = randomLoop(random, [0, 0, 1000, 1000], 8, 0.6);
    const turn = roll(d, 12);
    const lobes = parts.map((want, i) => {
      const [ux, uy] = DIRS[(turn + i * step) % 12];
      const p = loop[i];
      const f = 0.9 + len(p[0] - 500, p[1] - 500) / 4000;
      return lobe(cx + ux * r * f * 1.2, cy + uy * r * f * 0.9, want, i);
    });
    return {
      lobes,
      necks: chain(k),
      wet: (i) => len((m.at[i][0] - cx) / 1.2, (m.at[i][1] - cy) / 0.9) < r * 0.5,
    };
  }

  const isles = shape === 'islands';
  const k = count < 10 ? 2 : isles ? (count < 16 ? 3 : count < 30 ? 4 : 5) : count < 28 ? 2 : 3;
  const parts = shares(count - (isles ? 0 : k - 1), uneven(k));
  const sep = isles ? 1.2 : 1.9 - radius(count / k) * 0.12;
  const between = (a: number, b: number) => radius(parts[a]) + radius(parts[b]) + sep;
  const spots: Point[] = [];
  if (k === 2) {
    const s = between(0, 1) / 2;
    const t = tilt * (0.2 + d() * 0.6);
    spots.push([-s, t], [s, -t]);
  } else if (k === 3) {
    const s = between(0, 1);
    const t = between(1, 2);
    const drop = isles ? 0.5 : 0.22;
    spots.push(
      [-s * 0.92, tilt * s * drop * d()],
      [0, -tilt * s * drop],
      [t * 0.92, tilt * t * drop * (0.4 + d())],
    );
  } else {
    const sx = between(0, 1) / 2 + (k === 4 ? 0.4 : 0.3);
    const sy = between(1, 2) / 2 - (k === 4 ? 0.3 : 0.1);
    if (k === 4)
      spots.push([-sx, -sy * 0.8], [sx * 0.9, -sy], [sx * 1.15, sy * 0.9], [-sx * 0.8, sy]);
    else
      spots.push(
        [-sx * 2, -sy * 0.5],
        [0, -sy],
        [sx * 2, -sy * 0.4],
        [sx * 1.1, sy * 1.1],
        [-sx * 1.1, sy * 1.1],
      );
    for (const p of spots) {
      p[0] = p[0] * flip + jitter(0.8);
      p[1] = p[1] * tilt + jitter(0.6);
    }
  }
  return {
    lobes: spots.map((p, i) => lobe(cx + p[0], cy + p[1], parts[i], i)),
    necks: isles ? [] : chain(k),
  };
}

const NECK = 99;

/** Grows the lobes of a plan into exactly `count` cells of land. */
function grow(m: Mesh, plan: Plan, count: number, d: Dice, strict: boolean): number[] | null {
  const { lobes } = plan;
  const of = new Array<number>(m.size).fill(-1);
  const noise: number[] = [];
  for (let i = 0; i < m.size; i++) noise.push(d());
  const have = lobes.map(() => 0);
  let cells: number[] = [];
  const take = (i: number, g: number) => {
    of[i] = g;
    cells.push(i);
  };
  const free = (i: number, g: number) => {
    if (of[i] >= 0 || !m.inner[i] || (strict && plan.wet?.(i))) return false;
    for (const j of m.near[i]) if (of[j] >= 0 && of[j] !== g) return false;
    return true;
  };
  for (let l = 0; l < lobes.length; l++) {
    const { seed, group } = lobes[l];
    if (!free(seed, group)) return null;
    take(seed, group);
    have[l]++;
  }
  const extend = (l: number) => {
    const g = lobes[l].group;
    const home = m.at[lobes[l].seed];
    let best = -1;
    let low = Infinity;
    for (const i of cells) {
      if (of[i] !== g) continue;
      for (const j of m.near[i]) {
        if (!free(j, g)) continue;
        let touch = 0;
        for (const k of m.near[j]) if (of[k] >= 0) touch++;
        const s =
          len(m.at[j][0] - home[0], (m.at[j][1] - home[1]) * 1.15) + noise[j] * 1.1 - touch * 0.75;
        if (s < low) {
          low = s;
          best = j;
        }
      }
    }
    if (best < 0) return false;
    take(best, g);
    have[l]++;
    return true;
  };
  const stuck = lobes.map(() => false);
  for (let going = true; going; ) {
    going = false;
    for (let l = 0; l < lobes.length; l++) {
      if (stuck[l] || have[l] >= lobes[l].want) continue;
      if (extend(l)) going = true;
      else stuck[l] = true;
    }
  }
  if (strict && stuck.some((s) => s)) return null;

  // Necks cross the narrowest water between two groups.
  for (const [a, b] of plan.necks) {
    const from = cells.filter((i) => of[i] === a);
    const way = routes(m.board, from, { open: (i) => m.inner[i] && (of[i] < 0 || of[i] === b) });
    let end = -1;
    let low = Infinity;
    for (const i of cells) {
      if (of[i] !== b || way.steps[i] < 0) continue;
      const s = way.steps[i] + noise[i] * 0.9;
      if (s < low) {
        low = s;
        end = i;
      }
    }
    if (end < 0) return null;
    const path = way.path(end)!.slice(1, -1);
    if (strict && path.length > 2) return null;
    for (const i of path) take(i, NECK);
  }

  for (let l = 0, miss = 0; cells.length < count && miss < lobes.length; l = (l + 1) % lobes.length)
    miss = extend(l) ? 0 : miss + 1;
  if (cells.length < count) return null;

  // Trims tips that stick out, whose neighbors stay joined without them.
  while (cells.length > count) {
    let cut = -1;
    let fewest = 7;
    for (const i of cells) {
      if (of[i] === NECK) continue;
      let n = 0;
      let arcs = 0;
      let held = false;
      for (let k = 0; k < 6; k++) {
        const here = of[m.near[i][k]];
        if (here === NECK) held = true;
        if (here >= 0) {
          n++;
          if (of[m.near[i][(k + 5) % 6]] < 0) arcs++;
        }
      }
      if (!held && arcs === 1 && n < fewest) {
        fewest = n;
        cut = i;
      }
    }
    if (cut < 0) return null;
    of[cut] = -1;
    cells = cells.filter((i) => i !== cut);
  }

  // Small lakes fill in, trading places with a tip of the coast.
  const sea = new Uint8Array(m.size);
  sea[0] = 1;
  for (const i of flood(m.board, 0, (j) => of[j] < 0)) sea[i] = 1;
  for (let i = 0; i < m.size; i++) {
    if (of[i] >= 0 || sea[i]) continue;
    const lake = [i, ...flood(m.board, i, (j) => of[j] < 0)];
    for (const j of lake) sea[j] = 1;
    if (lake.length > 2) continue;
    for (const j of lake) {
      const g = of[m.near[j].find((k) => of[k] >= 0 && of[k] !== NECK) ?? -1];
      if (g === undefined) continue;
      let cut = -1;
      let fewest = 4;
      for (const c of cells) {
        if (of[c] !== g || m.near[c].includes(j)) continue;
        let n = 0;
        let arcs = 0;
        let held = false;
        for (let k = 0; k < 6; k++) {
          const here = of[m.near[c][k]];
          if (here === NECK) held = true;
          if (here >= 0) {
            n++;
            if (of[m.near[c][(k + 5) % 6]] < 0) arcs++;
          }
        }
        if (!held && arcs === 1 && n < fewest) {
          fewest = n;
          cut = c;
        }
      }
      if (cut < 0) break;
      of[cut] = -1;
      of[j] = g;
      cells[cells.indexOf(cut)] = j;
    }
  }
  return cells;
}

// Building one map

interface Made {
  map: TerritoryMap;
  score: number;
}

interface Want {
  count: number;
  regions: number;
  shape: LandShape;
  aspect: number;
  mountains: number;
  rivers: number;
  crossings: number;
  harbors: number;
  names: readonly string[];
  passes: boolean;
  front: number;
  landFront: number;
}

const board = (near: number[][]): FloodBoard => ({ size: near.length, neighbors: (i) => near[i] });

/** Splits joined cells into `k` joined groups of even size. */
function divide(cells: number[], k: number, near: number[][], at: Point[], d: Dice): number[][] {
  if (k <= 1 || cells.length < 2) return [cells];
  const inside = new Set(cells);
  const sub: FloodBoard = {
    size: near.length,
    neighbors: (i) => near[i].filter((j) => inside.has(j)),
  };
  const far = (from: number) => {
    const r = flood(sub, from, () => true);
    return r[r.length - 1];
  };
  const a = far(cells[roll(d, cells.length)]);
  const b = far(a);
  const left = Math.floor(k / 2);
  const want = Math.round((cells.length * left) / k);
  // Takes cells nearest one end, measured both by steps and across the map.
  const fromA = routes(sub, a).steps;
  const fromB = routes(sub, b).steps;
  const lean = (i: number) => fromA[i] - fromB[i] + (gap(at[i], at[a]) - gap(at[i], at[b])) * 0.5;
  const first = [a];
  const got = new Set(first);
  while (first.length < want) {
    let best = -1;
    let low = Infinity;
    for (const i of first)
      for (const j of sub.neighbors(i)) {
        if (got.has(j)) continue;
        const s = lean(j);
        if (s < low) {
          low = s;
          best = j;
        }
      }
    got.add(best);
    first.push(best);
  }
  const rest = cells.filter((i) => !got.has(i));
  const restSet = new Set(rest);
  const joined = flood(sub, b, (i) => restSet.has(i));
  if (joined.length + 1 < rest.length) {
    // Pockets cut off from the rest stay with the first group.
    const keep = new Set([b, ...joined]);
    return [
      ...divide(
        cells.filter((i) => !keep.has(i)),
        left,
        near,
        at,
        d,
      ),
      ...divide([...keep], Math.min(k - left, keep.size), near, at, d),
    ];
  }
  return [...divide(first, left, near, at, d), ...divide(rest, k - left, near, at, d)];
}

function crosses(a: Point, b: Point, c: Point, e: Point) {
  const side = (p: Point, q: Point, r: Point) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, e) < 0 && side(c, e, a) * side(c, e, b) < 0;
}

/**
 * Orders places for mountains, inland ones mostly first. Each draws once
 * before sorting, because engines compare in different orders while sorting.
 */
function inlandFirst(list: number[], land: number[][], d: Dice) {
  return list
    .map((i) => ({ i, v: land[i].length + (land[i].length < 6 ? 0 : 2) + d() * 2.5 }))
    .sort((a, b) => b.v - a.v)
    .map((x) => x.i);
}

function build(w: Want, random: Random, d: Dice, strict: boolean): Made | null {
  const { count, shape } = w;
  const side = Math.ceil(Math.sqrt(count) * 2.2) + 7;
  const cols = Math.round(side * (shape === 'isthmus' && count >= 28 ? 1.5 : 1.25));
  const rows = Math.round(side * 0.95);
  const m = mesh(cols, rows, d, strict ? 1 : 0.6);
  const plan = planFor(shape, m, count, random, d, !strict);
  const grown = grow(m, plan, count, d, strict);
  if (!grown) return null;

  // Numbered from the top left, so that keyboard order reads naturally.
  const cells = grown.slice().sort((a, b) => a - b);
  const index = new Map<number, number>();
  cells.forEach((c, i) => {
    index.set(c, i);
  });
  const n = cells.length;
  const all = cells.map((_, i) => i);
  const land = cells.map((c) => m.near[c].filter((j) => index.has(j)).map((j) => index.get(j)!));
  const coast = land.map((l) => l.length < 6);
  const ground = board(land);

  // Corners sit in the middle of each three neighboring cells.
  const cornerOf = new Map<number, number>();
  const pts: Point[] = [];
  const corner = (a: number, b: number, c: number) => {
    const lo = Math.min(a, b, c);
    const hi = Math.max(a, b, c);
    const key = (lo * m.size + (a + b + c - lo - hi)) * m.size + hi;
    let k = cornerOf.get(key);
    if (k === undefined) {
      k = pts.length;
      cornerOf.set(key, k);
      const [p, q, r] = [m.at[a], m.at[b], m.at[c]];
      // Leaning toward one cell varies the lengths of edges.
      const u = 0.7 + d() * 0.6;
      const v = 0.7 + d() * 0.6;
      const t = 0.7 + d() * 0.6;
      const s = u + v + t;
      pts.push([(p[0] * u + q[0] * v + r[0] * t) / s, (p[1] * u + q[1] * v + r[1] * t) / s]);
    }
    return k;
  };
  const outline = cells.map((c) => m.near[c].map((j, k) => corner(c, j, m.near[c][(k + 1) % 6])));
  const mid = outline.map((o): Point => {
    let x = 0;
    let y = 0;
    for (const k of o) {
      x += pts[k][0];
      y += pts[k][1];
    }
    return [x / 6, y / 6];
  });

  // Landmasses.
  const mass = new Array<number>(n).fill(-1);
  const masses: number[][] = [];
  for (const i of all) {
    if (mass[i] >= 0) continue;
    const group = [i, ...flood(ground, i, () => true)];
    for (const j of group) mass[j] = masses.length;
    masses.push(group);
  }

  // Passes: territories whose loss cuts the land in two.
  const pass = all.map(() => false);
  const least = n >= 16 ? 3 : 2;
  const cuts: [number, number][] = [];
  for (const i of all) {
    if (land[i].length < 2 || land[i].length > 4) continue;
    const sizes = land[i].map(() => 0);
    const seen = new Set([i]);
    land[i].forEach((j, k) => {
      if (seen.has(j)) return;
      const part = [j, ...flood(ground, j, (x) => x !== i)];
      for (const x of part) seen.add(x);
      sizes[k] = part.length;
    });
    sizes.sort((a, b) => b - a);
    if (sizes[1] >= least) cuts.push([i, sizes[1]]);
  }
  cuts.sort((a, b) => land[a[0]].length - land[b[0]].length || b[1] - a[1]);
  const mostPasses = w.passes ? Math.max(1, Math.round(n / 10)) : 0;
  let passes = 0;
  for (const [i] of cuts) {
    if (passes >= mostPasses) break;
    if (routes(ground, i, { most: 2 }).reached.some((j) => pass[j])) continue;
    pass[i] = true;
    passes++;
  }

  // Regions.
  const big = masses.filter((g) => g.length >= 3);
  const homes = big.length ? big : masses;
  const per = shares(
    Math.max(homes.length, w.regions),
    homes.map((g) => g.length),
  );
  const groups: number[][] = [];
  homes.forEach((g, k) => {
    const parts = Math.min(per[k], Math.max(1, Math.floor(g.length / 2)));
    let best = divide(g, parts, land, mid, d);
    const uneven = (list: number[][]) => {
      const sizes = list.map((l) => l.length);
      return Math.max(...sizes) - Math.min(...sizes) + Math.abs(list.length - parts) * 5;
    };
    for (let t = 0; t < 4 && uneven(best) > 1; t++) {
      const other = divide(g, parts, land, mid, d);
      if (uneven(other) < uneven(best)) best = other;
    }
    for (const part of best) groups.push(part);
  });
  const region = new Array<number>(n).fill(-1);
  groups.forEach((g, r) => {
    for (const i of g) region[i] = r;
  });

  // Crossings over the sea.
  const near = land.map((l) => l.slice());
  const joined = board(near);
  const sea: [number, number][] = [];
  const shore = all.filter((i) => coast[i]);
  const clear = (a: number, b: number) => {
    const line = [mid[a], mid[b]];
    for (const i of all)
      if (i !== a && i !== b && distanceToPath(mid[i], line, false) < 0.75) return false;
    for (const [c, e] of sea)
      if (c !== a && c !== b && e !== a && e !== b && crosses(mid[a], mid[b], mid[c], mid[e]))
        return false;
    return true;
  };
  const pairs: [number, number, number][] = [];
  for (let x = 0; x < shore.length; x++)
    for (let y = x + 1; y < shore.length; y++) {
      const a = shore[x];
      const b = shore[y];
      const g = gap(mid[a], mid[b]);
      if (g < 5.5 && !land[a].includes(b)) pairs.push([a, b, g]);
    }
  pairs.sort((p, q) => p[2] - q[2]);
  const link = (a: number, b: number) => {
    sea.push([a, b]);
    near[a].push(b);
    near[b].push(a);
  };
  const root = masses.map((_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : find(root[k]));
  let parts = masses.length;
  for (const [a, b] of pairs) {
    if (parts === 1) break;
    const [x, y] = [find(mass[a]), find(mass[b])];
    if (x === y || !clear(a, b)) continue;
    root[x] = y;
    parts--;
    link(a, b);
  }
  if (parts > 1) {
    if (strict) return null;
    for (let k = 0; k < masses.length; k++)
      for (let l = k + 1; l < masses.length; l++) {
        if (find(k) === find(l)) continue;
        let best: [number, number, number] = [0, 0, Infinity];
        for (const a of masses[k])
          for (const b of masses[l]) {
            const g = gap(mid[a], mid[b]);
            if (g < best[2]) best = [a, b, g];
          }
        root[find(k)] = find(l);
        link(best[0], best[1]);
      }
  }
  const ports = new Set(sea.flat());
  let extra = 0;
  for (const [a, b, g] of pairs) {
    if (extra >= w.crossings || g > 3.6) break;
    if (ports.has(a) || ports.has(b)) continue;
    if (near[a].some((j) => ports.has(j)) && near[b].some((j) => ports.has(j))) continue;
    const steps = routes(joined, a, { most: 6 }).steps[b];
    if (steps >= 0 && steps < 5) continue;
    if (!clear(a, b)) continue;
    link(a, b);
    ports.add(a);
    ports.add(b);
    extra++;
  }

  // Islets too small for a region of their own join the one across the water.
  for (const g of masses) {
    if (region[g[0]] >= 0) continue;
    const r = routes(joined, g);
    const to = r.reached.find((i) => region[i] >= 0)!;
    for (const i of g) {
      region[i] = region[to];
      groups[region[to]].push(i);
    }
  }

  // Without a true pass, the busiest narrow way between regions serves.
  if (w.passes && !passes && n >= 8) {
    let best = -1;
    let top = 0;
    for (const i of all) {
      if (!coast[i] || land[i].length < 2 || land[i].length > 3) continue;
      const out = land[i].filter((j) => region[j] !== region[i]).length;
      if (!out || out === land[i].length) continue;
      const s = 4 - land[i].length + out + d();
      if (s > top) {
        top = s;
        best = i;
      }
    }
    if (best >= 0) pass[best] = true;
  }

  // Mountains run in ridges, mostly inland.
  const high = all.map(() => false);
  let peaks = Math.round(n * w.mountains);
  const starts = inlandFirst(
    scatter(random, Math.ceil(peaks / 3) + 2, {
      from: all,
      gap: 2.6,
      apart: (a, b) => gap(mid[a], mid[b]),
      fits: (i) => !pass[i] && land[i].length >= (n < 12 ? 2 : 3),
    }),
    land,
    d,
  );
  for (const s of starts.concat(all.filter((i) => !pass[i] && !starts.includes(i)))) {
    if (peaks <= 0) break;
    let i = s;
    let dx = 0;
    let dy = 0;
    for (let k = Math.min(peaks, 2 + roll(d, 3)); k > 0 && i >= 0; k--) {
      if (high[i]) break;
      high[i] = true;
      peaks--;
      let next = -1;
      let top = -Infinity;
      for (const j of land[i]) {
        if (high[j] || pass[j] || land[j].some((x) => x !== i && high[x] && !land[i].includes(x)))
          continue;
        const ex = mid[j][0] - mid[i][0];
        const ey = mid[j][1] - mid[i][1];
        const v = ex * dx + ey * dy + land[j].length * 0.3 + d() * 0.8;
        if (v > top) {
          top = v;
          next = j;
        }
      }
      if (next >= 0) {
        dx = mid[next][0] - mid[i][0];
        dy = mid[next][1] - mid[i][1];
      }
      i = next;
    }
  }

  // Rivers follow borders downhill from high ground to the sea.
  const edgeKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  const links: { c: number; key: number; a: number; b: number }[][] = pts.map(() => []);
  const wetCorner = pts.map(() => false);
  const highCorner = pts.map(() => false);
  cells.forEach((c, i) => {
    for (let k = 0; k < 6; k++) {
      const p = outline[i][(k + 5) % 6];
      const q = outline[i][k];
      if (high[i]) highCorner[q] = true;
      const j = index.get(m.near[c][k]);
      if (j === undefined) {
        wetCorner[p] = wetCorner[q] = true;
        continue;
      }
      if (j < i) continue;
      const key = edgeKey(i, j);
      links[p].push({ c: q, key, a: i, b: j });
      links[q].push({ c: p, key, a: i, b: j });
    }
  });
  // Steps from each inner corner down to the coast.
  const down = pts.map((_, c): number => (wetCorner[c] ? 0 : -1));
  const queue = pts.flatMap((_, c) => (wetCorner[c] ? [c] : []));
  for (let k = 0; k < queue.length; k++)
    for (const l of links[queue[k]])
      if (down[l.c] < 0) {
        down[l.c] = down[queue[k]] + 1;
        queue.push(l.c);
      }
  const river = new Set<number>();
  const used = new Set<number>();
  const sources = pts
    .map((_, c) => c)
    .filter((c) => down[c] > 0)
    .map((c) => ({ c, v: down[c] * 2 + (highCorner[c] ? 2.5 : 0) + d() * 1.5 }))
    .sort((a, b) => b.v - a.v);
  const mouths: Point[] = [];
  let rivers = 0;
  for (const { c } of sources) {
    if (rivers >= w.rivers) break;
    if (used.has(c) || mouths.some((p) => gap(p, pts[c]) < 2.2)) continue;
    const run: (typeof links)[0] = [];
    const seen = new Set([c]);
    let here = c;
    while (down[here] > 0 && run.length < 8) {
      let pick: (typeof links)[0][0] | null = null;
      let top = -Infinity;
      for (const l of links[here]) {
        if (seen.has(l.c) || used.has(l.c)) continue;
        const drop = down[here] - down[l.c];
        if (drop < 0 || (drop === 0 && run.length > 3)) continue;
        // A river that hugs one territory goes nowhere.
        const hugs = (i: number) => run.filter((q) => q.a === i || q.b === i).length;
        if (hugs(l.a) > 1 || hugs(l.b) > 1) continue;
        // Rivers like to part regions and to wander before reaching the sea.
        const v =
          d() * 1.5 +
          (region[l.a] !== region[l.b] ? 1.2 : 0) +
          (down[l.c] === 0 && run.length < 2 ? -1.6 : 0) +
          (drop === 0 ? -0.6 : 0);
        if (v > top) {
          top = v;
          pick = l;
        }
      }
      if (!pick) break;
      run.push(pick);
      seen.add(pick.c);
      here = pick.c;
    }
    if (down[here] !== 0 || run.length < (n < 12 ? 1 : 2)) continue;
    for (const l of run) river.add(l.key);
    for (const x of seen) {
      used.add(x);
      for (const l of links[x]) used.add(l.c);
    }
    mouths.push(pts[c]);
    rivers++;
  }

  // Thin land has few inner corners, so a river there cuts across from coast to coast.
  if (rivers < w.rivers) {
    const cutsAcross = links
      .flatMap((ls, c) => (wetCorner[c] ? ls.filter((l) => l.c > c && wetCorner[l.c]) : []))
      .map((l) => ({ l, v: d() + (region[l.a] !== region[l.b] ? 1 : 0) }))
      .sort((a, b) => b.v - a.v);
    for (const { l } of cutsAcross) {
      if (rivers >= w.rivers) break;
      if (pass[l.a] || pass[l.b] || mouths.some((p) => gap(p, mid[l.a]) < 2.5)) continue;
      river.add(l.key);
      mouths.push(mid[l.a]);
      rivers++;
    }
  }

  // Harbors spread along the coasts, one to a region where they can.
  const harbor = all.map(() => false);
  const docks: number[] = [];
  const open = shore.filter((i) => !pass[i] && !high[i]);
  for (const want of [3, 2, 1])
    for (const i of scatter(random, w.harbors - docks.length, {
      from: open,
      gap: want,
      apart: (a, b) => gap(mid[a], mid[b]),
      taken: docks,
      fits: (i, got) => want < 3 || ![...docks, ...got].some((j) => region[j] === region[i]),
    })) {
      docks.push(i);
      harbor[i] = true;
    }

  // Fit the land to the frame.
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const pad = w.harbors ? 0.48 : 0.3;
  const lw = x1 - x0 + 2 * pad;
  const lh = y1 - y0 + 2 * pad;
  const ratio = lw / lh;
  // Stretches a little toward the wanted shape and hugs the land.
  const stretch = clamp(Math.sqrt(w.aspect / ratio), 0.92, 1.1);
  const kx = SPAN * stretch;
  const ky = SPAN / stretch;
  const fw = lw * kx;
  const fh = lh * ky;
  const ox = (fw - (x1 - x0) * kx) / 2;
  const oy = (fh - (y1 - y0) * ky) / 2;
  const fx = (x: number) => Math.round((x - x0) * kx + ox);
  const fy = (y: number) => Math.round((y - y0) * ky + oy);

  const name = namer(d);
  const regions: TerritoryRegion[] = groups.map((g, r) => ({
    name: w.names[r] ?? name('region'),
    territories: g.slice().sort((a, b) => a - b),
  }));
  const territories = all.map((i): Territory => {
    const terrain: TerritoryTerrain = high[i] ? 'mountain' : 'plain';
    return {
      name: name(pass[i] ? 'pass' : high[i] ? 'mountain' : harbor[i] ? 'coast' : 'plain'),
      at: [fx(mid[i][0]), fy(mid[i][1])],
      region: region[i],
      terrain,
      coast: coast[i],
      pass: pass[i],
      harbor: harbor[i],
      outline: outline[i],
    };
  });
  const borders: TerritoryBorder[] = [];
  for (const a of all)
    for (const b of land[a])
      if (b > a) borders.push({ a, b, kind: river.has(edgeKey(a, b)) ? 'river' : 'open' });
  for (const [a, b] of sea) borders.push({ a: Math.min(a, b), b: Math.max(a, b), kind: 'sea' });
  const corners: number[] = [];
  for (const [x, y] of pts) corners.push(fx(x), fy(y));

  const sizes = groups.map((g) => g.length);
  const spread = Math.max(...sizes) - Math.min(...sizes);
  const off = Math.abs(ratio - w.aspect) / w.aspect;
  const score =
    10 -
    off * 10 -
    spread * 0.6 -
    Math.abs(groups.length - w.regions) * 2 -
    (w.rivers - rivers) * 1.5 -
    (passes || !w.passes ? 0 : 1.5) -
    peaks;
  return {
    map: {
      shape,
      width: Math.round(fw),
      height: Math.round(fh),
      territories,
      borders,
      regions,
      corners,
    },
    score,
  };
}

// Symmetric maps: one half grows and the other repeats it after half a turn.

/** The neighbors of the last mesh size built, which every try at one map shares. */
let lattice: Mesh | null = null;

/** A mesh around the origin in which cell `i` and cell `size - 1 - i` face each other. */
function twinMesh(cols: number, rows: number, d: Dice, rough: number): Mesh {
  if (lattice?.w !== cols || lattice.h !== rows * ROW) lattice = mesh(cols, rows, () => 0, 0);
  // Draws what `mesh` would, so that seeds keep their maps.
  for (let k = 15 + 2 * cols * rows; k > 0; k--) d();
  const m: Mesh = { ...lattice, at: new Array<Point>(lattice.size) };
  const { size, at } = m;
  const reach = Math.min(cols, rows) * 0.25;
  const swells = [0, 1].map(() => [
    (1.5 + d() * reach) * (d() < 0.5 ? -1 : 1),
    (d() - 0.5) * reach * 2,
    (d() < 0.5 ? -1 : 1) * (0.3 + d() * 0.3) * rough,
    1.5 + d() * 1.5,
  ]);
  const cx = (cols - 0.5) / 2;
  const cy = ((rows - 1) * ROW) / 2;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const odd = r & 1;
      if (i < size / 2) {
        const x = c + odd * 0.5 - cx;
        const y = r * ROW - cy;
        let mx = 0;
        let my = 0;
        for (const [sx, sy, k, rad] of swells)
          for (const s of [1, -1]) {
            const dx = x - sx * s;
            const dy = y - sy * s;
            const f = (k * 0.5) / (1 + (dx * dx + dy * dy) / (rad * rad));
            mx += dx * f;
            my += dy * f;
          }
        const px = x + mx + (d() - 0.5) * 0.5 * rough;
        const py = y + my + (d() - 0.5) * 0.5 * rough;
        at[i] = [px, py];
        at[size - 1 - i] = [-px, -py];
      }
    }
  return m;
}

interface HalfLobe {
  /** The line the lobe grows along, or one point. */
  spine: Point[];
  want: number;
  group: number;
  /**
   * Starts this lobe one empty step from the land of this group, or from the
   * middle when -1, in the direction of the first point of `spine`.
   */
  off?: number;
}

interface HalfPlan {
  lobes: HalfLobe[];
  /** Groups that meet their own twin across the middle. */
  meets: number[];
  /** Pairs of groups joined by a neck. A group paired with itself meets its twin by a neck. */
  necks: [number, number][];
  /** Which side of the middle a point lies on. Must change sign with the point. */
  side: (p: Point) => number;
  wet?: (p: Point) => boolean;
  /** Lets islands of one half lie anywhere, so long as water parts the halves. */
  roam?: boolean;
  /** Whether the lobes curve around an inner sea. */
  ring?: boolean;
  /** Whether other groups are islands apart from the one that meets its twin. */
  islets?: boolean;
}

/** A unit vector turned a little from east. */
function lean(d: Dice, most: number): Point {
  const t = (d() * 2 - 1) * most;
  const l = len(1, t);
  return [1 / l, t / l];
}
const turnBy = (p: Point, u: Point): Point => [
  p[0] * u[0] - p[1] * u[1],
  p[0] * u[1] + p[1] * u[0],
];

/** `join` is how many borders by land the halves must share. */
function halfPlan(shape: LandShape, h: number, d: Dice, loose: boolean, join = 0): HalfPlan {
  const j = (k: number) => (d() - 0.5) * 2 * k;
  const u = (a: number, b: number) => a + d() * (b - a);
  const sign = () => (d() < 0.5 ? -1 : 1);
  const slant = j(0.45);
  const curl = j(1.4);
  // The seam between the halves bends like an S.
  const side = (p: Point) =>
    -(p[0] + slant * p[1] + (curl * p[1] * Math.abs(p[1])) / (2 + p[1] * p[1]));
  const straight = (p: Point) => -(p[0] + slant * 0.5 * p[1]);
  const lobe = (want: number, group: number, ...spine: Point[]): HalfLobe => ({
    spine,
    want,
    group,
  });
  const off = (from: number, l: HalfLobe): HalfLobe => ({ ...l, off: from });
  const r = radius(h);

  // Territories one half needs along the seam for `join` borders.
  const along = Math.ceil(join / 2) + 1;
  if (loose)
    return {
      lobes: [
        join > 2
          ? lobe(h, 0, [-0.5, -along / 2], [-0.5, along / 2])
          : lobe(h, 0, [-0.5, 0], [-r * 1.2, 0]),
      ],
      meets: [0],
      necks: [],
      side: (p) => -p[0] || -p[1],
    };

  if (shape === 'mainland') {
    let kind = h < 6 ? 2 : roll(d, 4);
    if (join > 3 && (kind === 0 || kind === 3)) kind = 2;
    if (kind === 0) {
      // A cape off each side, joined by a neck.
      const tip = Math.max(2, Math.round(h * u(0.25, 0.35)));
      const body = h - tip - 1;
      const b = radius(body);
      const [p, q] = shares(body, [1.2, 0.9]);
      const s = sign();
      return {
        lobes: [
          lobe(p, 0, [-0.5, 0], [-b * 0.8, -s * b * 0.3]),
          lobe(q, 0, [-b * 0.6, -s * b * 0.3], [-b * u(0.3, 1), -s * b * 1.1]),
          off(0, lobe(tip, 1, [-8, s * u(1, 9)])),
        ],
        meets: [0],
        necks: [[0, 1]],
        side,
      };
    }
    if (kind === 1) {
      // Each side hooks around a bay.
      const [p, q] = shares(h, [1.2, 1]);
      const reach = r * u(1.1, 1.5);
      const drop = r * u(1.2, 1.6);
      const back = u(0.5, 1.1) * r;
      const bay: Point = [-reach + r * 0.8, drop * 0.75];
      const bite = r * u(0.42, 0.55);
      return {
        lobes: [
          lobe(p, 0, [-0.4, -0.2], [-reach, -drop * u(0.1, 0.4)]),
          lobe(q, 0, [-reach, 0], [-reach, drop * 0.7], [-reach + back, drop * 1.05]),
        ],
        meets: [0],
        necks: [],
        side,
        wet: (pt) => gap(pt, bay) < bite,
      };
    }
    if (kind === 2) {
      // A broad body with a bite out of each coast.
      const [p, q] = shares(h, [1.2, 1]);
      const lift = u(0.2, 0.9) * r;
      const bay: Point = [-r * u(0.5, 1.2), r * u(1.05, 1.3)];
      const bite = r * u(0.45, 0.6);
      return {
        lobes: [
          lobe(p, 0, [-0.5, 0], [-r * 0.9, -lift * 0.5]),
          lobe(q, 0, [-r * 0.8, -lift * 0.4], [-r * u(1.1, 1.7), -lift - r * u(0.2, 0.8)]),
        ],
        meets: [0],
        necks: [],
        side,
        wet: (pt) => gap(pt, bay) < bite,
      };
    }
    // Two arms that close around a lake in the middle.
    const [p, q] = shares(h, [1.3, 1]);
    const wide = r * u(1.2, 1.5);
    const tall = r * u(0.95, 1.15);
    const lake = r * u(0.62, 0.72);
    return {
      lobes: [
        lobe(p, 0, [-0.3, -tall], [-wide, -tall * 0.6], [-wide * 1.1, tall * 0.3]),
        lobe(q, 0, [-wide, tall * 0.3], [-wide * 0.5, tall], [-0.3, tall]),
      ],
      meets: [0],
      necks: [],
      side: straight,
      wet: (pt) => len(pt[0] / 1.3, pt[1]) < lake,
    };
  }

  if (shape === 'isthmus') {
    let kind = h < 7 ? 1 : roll(d, 4);
    if (join > 1 && kind === 1) kind = 0;
    if (kind === 1) {
      // Two lands and one neck through the middle.
      const body = h - 1;
      const b = radius(body);
      const [p, q] = shares(body, [1.1, 1]);
      return {
        lobes: [
          off(-1, lobe(p, 0, [-6, u(-1, 5)], [-6 - b * 0.4, 2 + b * u(-0.4, 0.6)])),
          lobe(q, 0, [-b - 1.2, 0.5], [-b * 0.7 - 1.2, 0.5 + sign() * b * 1.1]),
        ],
        meets: [],
        necks: [[0, 0]],
        side: straight,
      };
    }
    // A shared middle and a land folded off each side, so the whole stays compact.
    let mid = Math.max(2, Math.round(h * u(0.25, 0.38)));
    if (join > 1) mid = Math.min(Math.max(mid, join + 1, 2), Math.max(2, h - 2));
    const outer = h - mid - 1;
    const a = radius(mid * 2);
    const b = radius(outer);
    const far: Point = kind === 0 ? [-9, u(2, 6)] : [-u(3, 6), 9];
    const bend: Point = kind === 0 ? [-b * 0.2, b * u(0.4, 0.9)] : [-b * u(0.5, 1), b * 0.2];
    return {
      lobes: [
        lobe(mid, 0, [-0.4, 0], [-a * 0.5, -j(a * 0.4)]),
        off(0, lobe(outer, 1, far, [far[0] + bend[0], far[1] + bend[1]])),
      ],
      meets: [0],
      necks: [[0, 1]],
      side: (p) => -(p[0] - 0.3 * p[1]),
    };
  }

  if (shape === 'islands') {
    const k = h < 7 ? 1 : h < 15 ? 2 : 3;
    if (join > 0) {
      // The first island of each half joins its twin across the middle.
      const least = Math.min(h, Math.max(2, join + 1));
      const many = h - least < 3 ? 1 : Math.min(k, 1 + Math.floor((h - least) / 3));
      const home = many === 1 ? h : Math.max(least, Math.round(h / many));
      const rest = many === 1 ? [] : shares(h - home, Array(many - 1).fill(1));
      const R0 = radius(home);
      const s = sign();
      const lobes = [lobe(home, 0, [-0.5, -R0 * 0.4], [-R0 * 0.9, R0 * u(-0.2, 0.5)])];
      rest.forEach((want, i) => {
        const dir: Point = i === 0 ? [-u(2, 8), s * u(4, 9)] : [-8, -s * u(2, 8)];
        lobes.push(off(0, lobe(want, i + 1, dir, [dir[0] - 0.5, dir[1] + 0.3])));
      });
      return { lobes, meets: [0], necks: [], side: straight, islets: true };
    }
    const parts = shares(
      h,
      Array.from({ length: k }, () => (h < 12 ? 1 : u(0.9, 1.1))),
    );
    const rs = parts.map(radius);
    const sep = u(1.1, 1.4);
    const spots: Point[] = [];
    const kind = roll(d, 3);
    if (k === 1) spots.push([-(rs[0] + 1), j(1)]);
    else {
      const s = rs[0] + rs[1] + sep;
      if (kind === 0) {
        // Around open water.
        spots.push([-(rs[0] + 0.7) - u(0, 0.6), -s / 2], [-(rs[1] + 0.7) - u(0, 0.6), s / 2]);
      } else if (kind === 1) {
        // A zigzag.
        spots.push([-(rs[0] + 0.7), u(0.6, 1.3)]);
        spots.push([spots[0][0] - s * u(0.55, 0.8), spots[0][1] - s * 0.75]);
      } else {
        // Staggered across the middle.
        spots.push([-u(0.2, 1), -(rs[0] + 0.7)]);
        spots.push([spots[0][0] - s * 0.85, spots[0][1] + s * 0.55]);
      }
      if (k === 3) {
        const t = rs[1] + rs[2] + sep;
        const [x, y] = spots[1];
        if (kind === 0) spots.push([x - t * 0.85, 0]);
        else if (kind === 1) spots.push([x - t * 0.6, y + t * 0.8]);
        else spots.push([x + t * 0.1, y + t]);
      }
    }
    return {
      lobes: parts.map((want, i) => {
        const p = spots[i];
        const e = lean(d, 2);
        const l = rs[i] * u(0.1, 0.5);
        return lobe(
          want,
          i,
          [p[0] - e[0] * l, p[1] - e[1] * l],
          [p[0] + e[0] * l, p[1] + e[1] * l],
        );
      }),
      meets: [],
      necks: [],
      side: (p) => -p[0] || -p[1],
      roam: true,
    };
  }

  // Ring: each half is an arc around an inner sea.
  const R = Math.max(1.6, (h * 2) / (h > 12 ? 11 : 8.6) + u(0, 0.4));
  const sx = u(1.1, 1.5);
  const sy = u(0.85, 1);
  const from = roll(d, 12);
  const arc = (k: number, f = 1): Point => {
    const [ux, uy] = DIRS[(from + k) % 12];
    return [ux * R * sx * f, uy * R * sy * f];
  };
  // The seam runs between the ends of the arc.
  const cut = turnBy(DIRS[from], [0.966, -0.259]);
  const across = (p: Point) => cut[0] * (p[1] / sy) - cut[1] * (p[0] / sx);
  const lake = R * u(0.5, 0.62);
  const wet = (p: Point) => len(p[0] / sx, p[1] / sy) < lake;
  let kind = h < 7 ? 1 : [0, 0, 1, 2][roll(d, 4)];
  if (join > 0 && (kind === 1 || join > 2)) kind = 2;
  if (join > 2) {
    // A thicker ring leaves room for a wide join at each end.
    const T = Math.max(1.5, R * 0.8);
    const arcT = (k: number, f = 1): Point => {
      const [ux, uy] = DIRS[(from + k) % 12];
      return [ux * T * sx * f, uy * T * sy * f];
    };
    const eye = T * 0.45;
    return {
      side: across,
      ring: true,
      wet: (p) => len(p[0] / sx, p[1] / sy) < eye,
      lobes: [lobe(h, 0, ...[0, 1, 2, 3, 4, 5].map((k) => arcT(k, k === 2 || k === 3 ? 1.2 : 1)))],
      meets: [0],
      necks: [],
    };
  }
  const plan = { side: across, ring: true, wet };
  if (kind === 0) {
    // Two arcs a side with a neck between, closed all round.
    const [p, q] = shares(h - 1, [u(0.9, 1.3), u(0.8, 1.1)]);
    return {
      ...plan,
      lobes: [
        lobe(p, 0, arc(0), arc(1, u(1.1, 1.45)), arc(2)),
        lobe(q, 1, arc(5), arc(4, u(1, 1.2)), arc(3)),
      ],
      meets: [0, 1],
      necks: [[0, 1]],
    };
  }
  if (kind === 1)
    // One long arc a side, open to the sea at both ends.
    return {
      ...plan,
      lobes: [
        lobe(h, 0, arc(0, 1.1), arc(1, 1.25), arc(2, 1.3), arc(3, 1.25), arc(4, 1.2), arc(5, 1.1)),
      ],
      meets: [],
      necks: [],
    };
  // A closed ring that swells on each side.
  const swell = 1 + roll(d, 3);
  return {
    ...plan,
    lobes: [
      lobe(
        h,
        0,
        ...[0, 1, 2, 3, 4, 5].map((k) => arc(k, k === swell ? 1.5 : k === swell + 1 ? 1.2 : 1)),
      ),
    ],
    meets: [0],
    necks: [],
  };
}

/** Grows one half of a plan into exactly `h` cells. Their twins hold the other half. */
function growHalf(
  m: Mesh,
  plan: HalfPlan,
  h: number,
  d: Dice,
  strict: boolean,
  front: number,
  join = 0,
): number[] | null {
  const twin = (i: number) => m.size - 1 - i;
  const { roam } = plan;
  const mine = m.at.map((_, i) => {
    if (roam) return true;
    const a = Math.min(i, twin(i));
    return plan.side(m.at[a]) >= 0 === (i === a);
  });
  const lobes = plan.lobes.map((l) => ({ ...l }));
  const meets = new Set(plan.meets);
  const of = new Array<number>(m.size).fill(-1);
  const noise = m.at.map(() => d());
  const have = lobes.map(() => 0);
  let cells: number[] = [];
  const own = new Uint8Array(m.size);
  const take = (i: number, g: number) => {
    of[i] = g;
    of[twin(i)] = g;
    own[i] = 1;
    cells.push(i);
  };
  const drop = (i: number) => {
    of[i] = of[twin(i)] = -1;
    own[i] = 0;
  };
  const dry = (i: number) => mine[i] && m.inner[i] && of[i] < 0;
  const free = (i: number, g: number) => {
    if (!dry(i) || (strict && plan.wet?.(m.at[i]))) return false;
    for (const k of m.near[i]) {
      if (own[k]) {
        if (of[k] !== g) return false;
      } else if (of[k] >= 0) {
        if (!meets.has(g) || !meets.has(of[k])) return false;
      } else if (k === twin(i) && !meets.has(g)) return false;
    }
    return true;
  };
  const seam = (i: number) => m.near[i].some((k) => !mine[k]);
  const extend = (l: number) => {
    const g = lobes[l].group;
    let best = -1;
    let low = Infinity;
    for (const i of cells) {
      if (of[i] !== g) continue;
      for (const k of m.near[i]) {
        if (!free(k, g)) continue;
        let touch = 0;
        for (const x of m.near[k]) if (of[x] >= 0 || x === twin(k)) touch++;
        const s =
          distanceToPath(m.at[k], lobes[l].spine, false) +
          noise[k] * (lobes[l].off === undefined ? 1.1 : 0.8) -
          touch * (plan.ring ? 0.45 : 0.85);
        if (s < low) {
          low = s;
          best = k;
        }
      }
    }
    if (best < 0) return false;
    take(best, g);
    have[l]++;
    return true;
  };
  const fill = (which: number[]) => {
    const stuck = lobes.map(() => false);
    for (let going = true; going; ) {
      going = false;
      for (const l of which) {
        if (stuck[l] || have[l] >= lobes[l].want) continue;
        if (extend(l)) going = true;
        else stuck[l] = true;
      }
    }
    return !stuck.some(Boolean);
  };

  // Lays land along the seam first when the halves must share many borders by land.
  const layJoin = (g: number, l: number) => {
    const across = (i: number) => {
      let k = 0;
      for (const x of m.near[i])
        if (x === twin(i)) k++;
        else if (of[x] >= 0 && !own[x]) k += own[i] ? 1 : 2;
      return k;
    };
    const room = lobes.reduce((s, x) => s + (x.group === g ? x.want : 0), 0);
    let got = cells.reduce((s, i) => s + across(i), 0);
    while (got < join && cells.length < room) {
      let best = -1;
      let top = -Infinity;
      for (const i of cells) {
        if (of[i] !== g) continue;
        for (const x of m.near[i]) {
          if (!free(x, g) || !seam(x)) continue;
          const v = across(x) + noise[x] * 1.5;
          if (v > top) {
            top = v;
            best = x;
          }
        }
      }
      if (best < 0) break;
      got += across(best);
      take(best, g);
      let k = l;
      if (have[k] >= lobes[k].want)
        k = lobes.findIndex((x, y) => x.group === g && have[y] < x.want);
      have[k]++;
    }
  };

  // A closed ring starts from both ends of one crossing, so its arc is sure to close.
  let gate = -1;
  if (plan.ring && meets.size) {
    const last = lobes[lobes.length - 1];
    const p = lobes[0].spine[0];
    const q = last === lobes[0] ? last.spine[last.spine.length - 1] : last.spine[0];
    let low = Infinity;
    let head = -1;
    for (let i = 0; i < m.size; i++) {
      if (!free(i, lobes[0].group)) continue;
      for (const k of m.near[i]) {
        if (mine[k] || k === twin(i) || !free(twin(k), last.group)) continue;
        const s = gap(m.at[i], p) + gap(m.at[twin(k)], q);
        if (s < low) {
          low = s;
          head = i;
          gate = twin(k);
        }
      }
    }
    if (head < 0) return null;
    take(head, lobes[0].group);
    take(gate, last.group);
    have[0]++;
    have[lobes.length - 1]++;
    const way = routes(m.board, head, {
      open: (i) => i === gate || (dry(i) && !plan.wet?.(m.at[i])),
    });
    const path = way.path(gate)?.slice(1, -1).reverse();
    if (!path || path.length > h - 2) return null;
    if (lobes.length === 1) {
      for (const i of path) take(i, lobes[0].group);
      have[0] += path.length;
      if (join > 2) layJoin(lobes[0].group, 0);
    } else {
      const cut = Math.floor(path.length * (lobes[0].want / h));
      path.forEach((i, k) => {
        if (k === cut) return;
        const l = k < cut ? 0 : 1;
        take(i, lobes[l].group);
        have[l]++;
      });
      if (have[0] + have[1] >= h) return null;
    }
  }

  let open: number[] = [];
  for (let l = 0; l < lobes.length; l++) {
    const { group: g, spine, off } = lobes[l];
    const joins = cells.some((c) => of[c] === g);
    let steps: readonly number[] | null = null;
    let source = (i: number) => i;
    const hub: Point = [0, 0];
    if (off !== undefined) {
      if (!fill(open) && strict) return null;
      open = [];
      const from =
        off < 0
          ? m.at.flatMap((_, i) => (mine[i] && m.near[i].includes(twin(i)) ? [i] : []))
          : cells.filter((i) => of[i] === off);
      for (const i of from) {
        hub[0] += m.at[i][0] / from.length;
        hub[1] += m.at[i][1] / from.length;
      }
      const way = routes(m.board, from, { open: (i) => dry(i), most: 2 });
      steps = way.steps;
      source = (i) => way.path(i)!.pop()!;
    }
    let best = -1;
    let low = Infinity;
    for (let i = 0; i < m.size; i++) {
      if (joins) {
        if (!own[i] || of[i] !== g) continue;
      } else if (!free(i, g)) continue;
      let s = gap(m.at[i], spine[0]);
      if (steps) {
        if (steps[i] !== (off! < 0 ? 1 : 2)) continue;
        // Heads the asked way without seeking out the farthest tip.
        const [ox, oy] = [m.at[i][0] - hub[0], m.at[i][1] - hub[1]];
        const [tx, ty] = [spine[0][0] - hub[0], spine[0][1] - hub[1]];
        s = 4 - (4 * (ox * tx + oy * ty)) / (len(ox, oy) * len(tx, ty) || 1) + noise[i];
      } else if (meets.has(g) && !joins) {
        // Land that meets its twin starts on the seam.
        if (!seam(i)) continue;
        if (!m.near[i].includes(twin(i))) s += 3;
      }
      if (s < low) {
        low = s;
        best = i;
      }
    }
    if (best < 0) return null;
    if (steps) {
      const [dx, dy] = [m.at[best][0] - spine[0][0], m.at[best][1] - spine[0][1]];
      // Centers the lobe a little beyond where it starts, so it grows round.
      const src = m.at[source(best)];
      const [ox, oy] = [m.at[best][0] - src[0], m.at[best][1] - src[1]];
      const k = (radius(lobes[l].want) * 0.5) / (len(ox, oy) || 1);
      lobes[l].spine = spine.map((p): Point => [p[0] + dx + ox * k, p[1] + dy + oy * k]);
    }
    if (!joins) {
      take(best, g);
      have[l]++;
      if (join > 1 && l === 0 && meets.has(g)) layJoin(g, l);
    }
    open.push(l);
  }
  if (!fill(open) && strict) return null;

  const inside = (i: number) => mine[i] && m.inner[i];
  for (const [a, b] of plan.necks) {
    const from = cells.filter((i) => of[i] === a);
    const way = routes(m.board, from, {
      open: (i) => inside(i) && (of[i] < 0 || (a !== b && own[i] === 1 && of[i] === b)),
    });
    let path: number[] | null = null;
    let low = Infinity;
    for (const i of a === b ? way.reached : cells) {
      if (a === b ? !m.near[i].includes(twin(i)) : of[i] !== b || way.steps[i] < 0) continue;
      const s = way.steps[i] + noise[i] * 0.9;
      if (s < low) {
        low = s;
        path = a === b ? way.path(i)!.slice(0, -1) : way.path(i)!.slice(1, -1);
      }
    }
    if (!path) return null;
    if (strict && (path.length > (plan.ring ? 2 : 1) || path.length < 1)) return null;
    for (const i of path) take(i, NECK);
  }

  const land = (i: number) => of[i] >= 0;
  const closed = meets.size > 0 || plan.necks.some(([a, b]) => a === b);
  // Carries land that should meet its twin over to it.
  if (closed && !flood(m.board, cells[0], land).includes(twin(cells[0]))) {
    const way = routes(m.board, cells, { open: (i) => inside(i) && of[i] < 0, most: 3 });
    let end = -1;
    for (const i of [...cells, ...way.reached])
      if (m.near[i].some((k) => !mine[k] && (of[k] >= 0 || k === twin(i)))) {
        if (end < 0 || way.steps[i] < way.steps[end]) end = i;
      }
    if (end < 0) return null;
    const path = way.path(end)!;
    const g = of[path.pop()!];
    for (const i of path) take(i, g);
  }

  for (let l = 0, miss = 0; cells.length < h && miss < lobes.length; l = (l + 1) % lobes.length)
    miss = extend(l) ? 0 : miss + 1;
  if (cells.length < h) return null;

  const trim = (most: number) => {
    let cut = -1;
    let fewest = most;
    for (const i of cells) {
      if (of[i] === NECK) continue;
      let n = 0;
      let arcs = 0;
      let held = false;
      for (let k = 0; k < 6; k++) {
        const x = m.near[i][k];
        if (of[x] >= 0 && !own[x]) held = true;
        if (of[x] === NECK && !m.near[x].some((y) => y !== i && own[y] && of[y] === of[i]))
          held = true;
        if (of[x] >= 0) {
          n++;
          if (of[m.near[i][(k + 5) % 6]] < 0) arcs++;
        }
      }
      if (!held && arcs === 1 && n < fewest) {
        fewest = n;
        cut = i;
      }
    }
    if (cut < 0) return false;
    drop(cut);
    cells = cells.filter((i) => i !== cut);
    return true;
  };
  while (cells.length > h) if (!trim(7)) return null;

  // Puddles of a cell or two fill in.
  const sea = new Uint8Array(m.size);
  const wet = (from: number) => {
    const pool = [from];
    sea[from] = 1;
    for (let c = 0; c < pool.length; c++)
      for (const x of m.near[pool[c]])
        if (x >= 0 && !sea[x] && !land(x)) {
          sea[x] = 1;
          pool.push(x);
        }
    return pool;
  };
  wet(0);
  for (const i of cells.slice())
    for (const k of m.near[i]) {
      if (land(k) || sea[k] || !land(i) || !mine[k]) continue;
      const pool = wet(k);
      if (pool.length > 2) continue;
      if (of[i] === NECK) {
        if (strict) return null;
        continue;
      }
      for (const x of pool) {
        if (land(x) || !mine[x]) continue;
        const g = of[i];
        take(x, g);
        if (!trim(4)) return null;
      }
    }
  if (cells.length !== h) return null;

  // Widens the land between the halves when more borders are asked for.
  if (meets.size && front > 1) {
    const across = (i: number) => {
      let k = 0;
      for (const x of m.near[i])
        if (x === twin(i)) k++;
        else if (of[x] >= 0 && !own[x]) k += own[i] ? 1 : 2;
      return k;
    };
    const total = () => cells.reduce((s, i) => s + across(i), 0);
    // `total` overcounts, and `front` keeps it so that seeds keep their maps.
    const width =
      join > 0
        ? () => cells.reduce((s, i) => s + m.near[i].filter((x) => of[x] >= 0 && !own[x]).length, 0)
        : total;
    for (let k = 0; k < h && width() < front; k++) {
      let best = -1;
      let group = -1;
      let top = 0;
      for (const i of cells) {
        if (!meets.has(of[i])) continue;
        for (const x of m.near[i]) {
          if (!free(x, of[i])) continue;
          const gain = across(x);
          if (gain && gain + noise[x] > top) {
            top = gain + noise[x];
            best = x;
            group = of[i];
          }
        }
      }
      if (best < 0) break;
      take(best, group);
      if (!trim(7)) {
        drop(best);
        cells.pop();
        break;
      }
    }
  }

  // Land that should meet its twin does, and each half of it hangs together.
  const done = new Set<number>();
  let pieces = 0;
  for (const i of cells) {
    if (done.has(i)) continue;
    pieces++;
    const piece = [i, ...flood(m.board, i, land)];
    for (const x of piece) done.add(x);
    if (piece.includes(twin(i)) !== (plan.islets ? meets.has(of[i]) : closed)) return null;
    const mineHere = piece.filter((x) => own[x]);
    if (flood(m.board, i, (x) => own[x] === 1).length + 1 < mineHere.length) return null;
  }
  if (closed && pieces > 1 && !plan.islets) return null;
  return cells;
}

/** How many of `n` things each half gets. */
const perHalf = (n: number) => (n <= 0 ? 0 : Math.max(1, Math.round(n / 2)));

function buildTwins(w: Want, random: Random, d: Dice, strict: boolean): Made | null {
  const { count: n, shape } = w;
  const h = n / 2;
  const side = Math.ceil(Math.sqrt(n) * 2.6) + 8;
  const cols = Math.round(side * 1.3);
  const rows = 2 * Math.round((side * 1.05) / 2);
  const m = twinMesh(cols, rows, d, strict ? 1 : 0.6);
  const plan = halfPlan(shape, h, d, !strict, w.landFront);
  const grown = growHalf(m, plan, h, d, strict, Math.max(w.front, w.landFront), w.landFront);
  if (!grown) return null;
  if (w.landFront > 0) {
    const held = new Set(grown);
    let join = 0;
    for (const c of grown)
      for (const x of m.near[c])
        if (x === m.size - 1 - c) join++;
        else if (held.has(m.size - 1 - x)) join++;
    if (join < w.landFront) return null;
  }

  // While building, the twins of 0..h-1 are h..n-1.
  const own = grown.slice().sort((a, b) => a - b);
  const cells = [...own, ...own.map((c) => m.size - 1 - c)];
  const twin = (i: number) => (i < h ? i + h : i - h);
  const index = new Map<number, number>();
  cells.forEach((c, i) => {
    index.set(c, i);
  });
  const all = cells.map((_, i) => i);
  const half = all.slice(0, h);
  const land = all.map((i) =>
    i < h ? m.near[cells[i]].filter((j) => index.has(j)).map((j) => index.get(j)!) : [],
  );
  for (const i of half) land[i + h] = land[i].map(twin);
  const coast = land.map((l) => l.length < 6);
  const ground = board(land);

  const cornerOf = new Map<number, number>();
  const pts: Point[] = [];
  const keyOf = (a: number, b: number, c: number) => {
    const lo = Math.min(a, b, c);
    const hi = Math.max(a, b, c);
    return (lo * m.size + (a + b + c - lo - hi)) * m.size + hi;
  };
  const corner = (a: number, b: number, c: number) => {
    const key = keyOf(a, b, c);
    let k = cornerOf.get(key);
    if (k === undefined) {
      k = pts.length;
      const [p, q, r] = [m.at[a], m.at[b], m.at[c]];
      const u = 0.7 + d() * 0.6;
      const v = 0.7 + d() * 0.6;
      const t = 0.7 + d() * 0.6;
      const s = u + v + t;
      const x = (p[0] * u + q[0] * v + r[0] * t) / s;
      const y = (p[1] * u + q[1] * v + r[1] * t) / s;
      cornerOf.set(key, k);
      cornerOf.set(keyOf(m.size - 1 - a, m.size - 1 - b, m.size - 1 - c), k + 1);
      pts.push([x, y], [-x, -y]);
    }
    return k;
  };
  const outline = cells.map((c) => m.near[c].map((j, k) => corner(c, j, m.near[c][(k + 1) % 6])));
  const mid = outline.map((o): Point => {
    let x = 0;
    let y = 0;
    for (const k of o) {
      x += pts[k][0];
      y += pts[k][1];
    }
    return [x / 6, y / 6];
  });

  // Landmasses of one half.
  const mass = new Array<number>(n).fill(-1);
  const masses: number[][] = [];
  for (const i of half) {
    if (mass[i] >= 0) continue;
    const group = [i, ...flood(ground, i, (x) => x < h)];
    for (const j of group) mass[j] = mass[j + h] = masses.length;
    masses.push(group);
  }

  // Passes: losing one and its twin cuts the land apart.
  const pass = all.map(() => false);
  const least = n >= 16 ? 3 : 2;
  const cuts: [number, number][] = [];
  for (const i of w.passes ? half : []) {
    if (land[i].length < 2 || land[i].length > 4) continue;
    const open = (x: number) => x !== i && x !== i + h;
    const sizes: number[] = [];
    const seen = new Set<number>();
    for (const j of land[i]) {
      if (seen.has(j) || !open(j)) continue;
      const part = [j, ...flood(ground, j, open)];
      for (const x of part) seen.add(x);
      sizes.push(part.length);
    }
    sizes.sort((a, b) => b - a);
    if (sizes[1] >= least) cuts.push([i, sizes[1]]);
  }
  const touchesTwin = (i: number) => land[i].some((j) => j >= h);
  cuts.sort(
    (a, b) =>
      +touchesTwin(a[0]) - +touchesTwin(b[0]) ||
      land[a[0]].length - land[b[0]].length ||
      b[1] - a[1],
  );
  const mostPasses = Math.max(1, Math.round(h / 10));
  let passes = 0;
  for (const [i] of cuts) {
    if (passes >= mostPasses) break;
    if (routes(ground, i, { most: 2 }).reached.some((j) => pass[j])) continue;
    pass[i] = pass[i + h] = true;
    passes++;
  }

  // Regions stay within a half.
  const wanted = Math.max(1, Math.min(Math.round(w.regions / 2), Math.floor(h / 2)));
  const big = masses.filter((g) => g.length >= 3);
  const homes = big.length ? big : masses;
  const per = shares(
    Math.max(homes.length, wanted),
    homes.map((g) => g.length),
  );
  const groups: number[][] = [];
  homes.forEach((g, k) => {
    const parts = Math.min(per[k], Math.max(1, Math.floor(g.length / 2)));
    let best = divide(g, parts, land, mid, d);
    const uneven = (list: number[][]) => {
      const sizes = list.map((l) => l.length);
      return Math.max(...sizes) - Math.min(...sizes) + Math.abs(list.length - parts) * 5;
    };
    for (let t = 0; t < 6 && uneven(best) > 1; t++) {
      const other = divide(g, parts, land, mid, d);
      if (uneven(other) < uneven(best)) best = other;
    }
    for (const part of best) groups.push(part);
  });
  // One region spans both halves.
  const single = w.regions === 1;
  if (single) groups.splice(0, groups.length, half.slice());
  const R = groups.length;
  const twinRegion = (r: number) => (single ? r : r + R);
  const region = new Array<number>(n).fill(-1);
  groups.forEach((g, r) => {
    for (const i of g) {
      region[i] = r;
      region[i + h] = twinRegion(r);
    }
  });

  // Crossings over the sea, in pairs.
  const near = land.map((l) => l.slice());
  const joined = board(near);
  const sea: [number, number][] = [];
  const clear = (a: number, b: number) => {
    const line = [mid[a], mid[b]];
    for (const i of all)
      if (i !== a && i !== b && distanceToPath(mid[i], line, false) < 0.75) return false;
    for (const [c, e] of sea)
      if (c !== a && c !== b && e !== a && e !== b && crosses(mid[a], mid[b], mid[c], mid[e]))
        return false;
    if (b !== a + h && b >= h && crosses(mid[a], mid[b], mid[a + h], mid[twin(b)])) return false;
    return true;
  };
  const pairs: [number, number, number][] = [];
  for (const a of half) {
    if (!coast[a]) continue;
    for (const b of all) {
      if (!coast[b] || land[a].includes(b)) continue;
      // One of each mirrored pair.
      if (b < h ? b < a : b - h < a) continue;
      const g = gap(mid[a], mid[b]);
      if (g < 6.5) pairs.push([a, b, g]);
    }
  }
  pairs.sort((p, q) => p[2] - q[2]);
  const link = (a: number, b: number) => {
    const one = (x: number, y: number) => {
      sea.push([x, y]);
      near[x].push(y);
      near[y].push(x);
    };
    one(a, b);
    if (b !== a + h) one(a + h, twin(b));
  };
  const reach = () => 1 + flood(joined, 0, () => true).length;
  let reached = reach();
  for (const [a, b] of pairs) {
    if (reached === n) break;
    if (!clear(a, b) || routes(joined, a).steps[b] >= 0) continue;
    link(a, b);
    reached = reach();
  }
  if (reach() < n) {
    if (strict) return null;
    while (reach() < n) {
      const steps = routes(joined, 0).steps;
      let best: [number, number, number] = [0, 0, Infinity];
      for (const i of all)
        for (const j of all) {
          if (steps[i] < 0 || steps[j] >= 0) continue;
          const g = gap(mid[i], mid[j]);
          if (g < best[2]) best = [i, j, g];
        }
      if (best[0] < h) link(best[0], best[1]);
      else link(best[0] - h, twin(best[1]));
    }
  }
  const ports = new Set(sea.flat());
  let extra = 0;
  for (const [a, b, g] of pairs) {
    if (extra >= w.crossings || g > 3.6) break;
    if (b === a + h || (shape === 'ring' && plan.meets.length)) continue;
    // Crossings side by side between the halves look like rails.
    const beside = ([c, e]: [number, number]) =>
      Math.min(
        gap(mid[c], mid[a]) + gap(mid[e], mid[b]),
        gap(mid[c], mid[b]) + gap(mid[e], mid[a]),
      ) < 3;
    if (b >= h && sea.some(beside)) continue;
    if (ports.has(a) || ports.has(b)) continue;
    if (near[a].some((j) => ports.has(j)) && near[b].some((j) => ports.has(j))) continue;
    const steps = routes(joined, a, { most: 6 }).steps[b];
    if (steps >= 0 && steps < 5) continue;
    if (!clear(a, b)) continue;
    link(a, b);
    for (const x of [a, b, a + h, twin(b)]) ports.add(x);
    extra += 2;
  }
  // Adds crossings until the halves share as many borders as asked.
  const between = () => half.reduce((s, i) => s + near[i].filter((j) => j >= h).length, 0);
  for (const loose of strict ? [false] : [false, true]) {
    const list = loose
      ? half
          .flatMap((a) =>
            all.slice(a + h).map((b): [number, number, number] => [a, b, gap(mid[a], mid[b])]),
          )
          .sort((p, q) => p[2] - q[2])
      : pairs;
    for (const [a, b] of list) {
      if (between() >= w.front) break;
      if (b < h || near[a].includes(b)) continue;
      if (!loose && (!clear(a, b) || ports.has(a) || ports.has(b))) continue;
      link(a, b);
      for (const x of [a, b, a + h, twin(b)]) ports.add(x);
    }
  }
  if (between() < w.front) return null;

  for (const g of masses) {
    if (region[g[0]] >= 0) continue;
    const to = routes(joined, g).reached.find((i) => region[i] >= 0)!;
    const r = region[to] % R;
    for (const i of g) {
      region[i] = r;
      region[i + h] = twinRegion(r);
      groups[r].push(i);
    }
  }

  if (w.passes && !passes && n >= 8) {
    let best = -1;
    let top = -Infinity;
    for (const i of half) {
      if (!coast[i] || land[i].length < 2 || land[i].length > 3) continue;
      const out = land[i].filter((j) => region[j] !== region[i]).length;
      if (!out || out === land[i].length) continue;
      const s = 4 - land[i].length + out + d() - (touchesTwin(i) ? 2 : 0);
      if (s > top) {
        top = s;
        best = i;
      }
    }
    // Islands of one region each keep theirs at a landing.
    if (best < 0 && masses.length > 1)
      for (const i of half) {
        if (land[i].length < 2 || !near[i].some((j) => region[j] !== region[i])) continue;
        const s = d() - (near[i].some((j) => j >= h) ? 1 : 0);
        if (s > top) {
          top = s;
          best = i;
        }
      }
    if (best >= 0) pass[best] = pass[best + h] = true;
  }

  // Mountains.
  const high = all.map(() => false);
  let peaks = Math.min(perHalf(Math.round(n * w.mountains)), Math.floor(h / 2));
  const raise = (i: number) => {
    high[i] = high[i + h] = true;
    peaks--;
  };
  const starts = inlandFirst(
    scatter(random, Math.ceil(peaks / 3) + 2, {
      from: half,
      gap: 2.6,
      apart: (a, b) => gap(mid[a], mid[b]),
      fits: (i) => !pass[i] && land[i].length >= (n < 20 ? 2 : 3),
    }),
    land,
    d,
  );
  for (const s of starts.concat(
    random.shuffle(half).filter((i) => !pass[i] && !starts.includes(i)),
  )) {
    if (peaks <= 0) break;
    let i = s;
    let dx = 0;
    let dy = 0;
    for (let k = Math.min(peaks, 2 + roll(d, 2)); k > 0 && i >= 0; k--) {
      if (high[i]) break;
      raise(i);
      let next = -1;
      let top = -Infinity;
      for (const j of land[i]) {
        if (j >= h || high[j] || pass[j]) continue;
        if (land[j].some((x) => x !== i && high[x] && !land[i].includes(x))) continue;
        const ex = mid[j][0] - mid[i][0];
        const ey = mid[j][1] - mid[i][1];
        const v = ex * dx + ey * dy + land[j].length * 0.3 + d() * 0.8;
        if (v > top) {
          top = v;
          next = j;
        }
      }
      if (next >= 0) {
        dx = mid[next][0] - mid[i][0];
        dy = mid[next][1] - mid[i][1];
      }
      i = next;
    }
  }

  // Rivers run inside each half.
  const edgeKey = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  type Link = { c: number; a: number; b: number };
  const links: Link[][] = pts.map(() => []);
  const wetCorner = pts.map(() => false);
  const highCorner = pts.map(() => false);
  cells.forEach((c, i) => {
    for (let k = 0; k < 6; k++) {
      const p = outline[i][(k + 5) % 6];
      const q = outline[i][k];
      if (high[i]) highCorner[q] = true;
      const j = index.get(m.near[c][k]);
      if (j === undefined) {
        wetCorner[p] = wetCorner[q] = true;
        continue;
      }
      if (j < i || j >= h) continue;
      links[p].push({ c: q, a: i, b: j });
      links[q].push({ c: p, a: j, b: i });
    }
  });
  const down = pts.map((_, c): number => (wetCorner[c] ? 0 : -1));
  const queue = pts.flatMap((_, c) => (wetCorner[c] ? [c] : []));
  for (let k = 0; k < queue.length; k++)
    for (const l of links[queue[k]])
      if (down[l.c] < 0) {
        down[l.c] = down[queue[k]] + 1;
        queue.push(l.c);
      }
  const river = new Set<number>();
  const flow = (l: Link) => {
    river.add(edgeKey(l.a, l.b));
    river.add(edgeKey(l.a + h, l.b + h));
  };
  const used = new Set<number>();
  const sources = pts
    .map((_, c) => c)
    .filter((c) => down[c] > 0)
    .map((c) => ({ c, v: down[c] * 2 + (highCorner[c] ? 2.5 : 0) + d() * 1.5 }))
    .sort((a, b) => b.v - a.v);
  const mouths: Point[] = [];
  const streams = perHalf(w.rivers);
  let rivers = 0;
  for (const { c } of sources) {
    if (rivers >= streams) break;
    if (used.has(c) || mouths.some((p) => gap(p, pts[c]) < 2.2)) continue;
    const run: Link[] = [];
    const seen = new Set<number>([c]);
    let here = c;
    while (down[here] > 0 && run.length < 6) {
      let pick: Link | null = null;
      let top = -Infinity;
      for (const l of links[here]) {
        if (seen.has(l.c) || used.has(l.c)) continue;
        const drop = down[here] - down[l.c];
        if (drop < 0 || (drop === 0 && run.length > 2)) continue;
        const hugs = (i: number) => run.filter((q) => q.a === i || q.b === i).length;
        if (hugs(l.a) > 1 || hugs(l.b) > 1) continue;
        const v =
          d() * 1.5 +
          (region[l.a] !== region[l.b] ? 1.2 : 0) +
          (down[l.c] === 0 && run.length < 1 ? -1.6 : 0) +
          (drop === 0 ? -0.6 : 0);
        if (v > top) {
          top = v;
          pick = l;
        }
      }
      if (!pick) break;
      run.push(pick);
      seen.add(pick.c);
      here = pick.c;
    }
    if (down[here] !== 0 || run.length < (n < 24 ? 1 : 2)) continue;
    for (const l of run) flow(l);
    for (const x of seen) {
      used.add(x);
      for (const l of links[x]) used.add(l.c);
    }
    mouths.push(pts[c]);
    rivers++;
  }
  if (rivers < streams) {
    const across = links
      .flatMap((ls, c) => (wetCorner[c] ? ls.filter((l) => l.c > c && wetCorner[l.c]) : []))
      .map((l) => ({ l, v: d() + (region[l.a] !== region[l.b] ? 1 : 0) }))
      .sort((a, b) => b.v - a.v);
    for (const { l } of across) {
      if (rivers >= streams) break;
      if (pass[l.a] || pass[l.b] || mouths.some((p) => gap(p, mid[l.a]) < 2.2)) continue;
      flow(l);
      mouths.push(mid[l.a]);
      rivers++;
    }
  }

  // Harbors.
  const harbor = all.map(() => false);
  const docks: number[] = [];
  const berths = perHalf(w.harbors);
  const apart = (a: number, b: number) => Math.min(gap(mid[a], mid[b]), gap(mid[a], mid[b + h]));
  for (const want of [3, 2.2, 1.5, 0]) {
    const open = half.filter(
      (i) => coast[i] && !pass[i] && !docks.includes(i) && (want === 0 || !high[i]),
    );
    for (const i of scatter(random, berths - docks.length, {
      from: open,
      gap: want,
      apart,
      taken: docks,
      fits: (i, got) =>
        gap(mid[i], mid[i + h]) >= want &&
        (want < 3 || ![...docks, ...got].some((j) => region[j] === region[i])),
    })) {
      docks.push(i);
      harbor[i] = harbor[i + h] = true;
    }
  }

  // Turns and flips the whole map, laying its long way across.
  const flip = d() < 0.5 ? -1 : 1;
  const box = (u: Point) => {
    let x1 = 0;
    let y1 = 0;
    for (const p of pts) {
      const [x, y] = turnBy(p, u);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    return [x1, y1];
  };
  let spin: Point = [1, 0];
  let fit = -Infinity;
  for (let k = 0; k < 6; k++) {
    const u = DIRS[k];
    const [bx, by] = box(u);
    // Land that fills its frame draws larger.
    const v = -Math.abs(bx / by - w.aspect) - (bx * by) / n + d() * 0.15;
    if (v > fit) {
      fit = v;
      spin = u;
    }
  }
  // A gentle uneven warp keeps the two halves from looking stamped.
  const [ex, ey] = box(spin);
  const bow = (d() < 0.5 ? -1 : 1) * (0.06 + d() * 0.08) * Math.min(ey, 3);
  const taper = (d() - 0.5) * 0.3;
  const placed = pts.map((p): Point => {
    const [x0, y0] = turnBy(p, spin);
    const v = x0 / ex;
    return [x0 * flip, y0 * (1 + taper * v) + bow * (v * v * 2 - 0.7) * 2];
  });
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of placed) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const pad = w.harbors ? 0.48 : 0.3;
  const lw = x1 - x0 + 2 * pad;
  const lh = y1 - y0 + 2 * pad;
  const ratio = lw / lh;
  const stretch = clamp(Math.sqrt(w.aspect / ratio), 0.92, 1.1);
  const kx = SPAN * stretch;
  const ky = SPAN / stretch;
  const corners: number[] = [];
  for (const [x, y] of placed)
    corners.push(Math.round((x - x0 + pad) * kx), Math.round((y - y0 + pad) * ky));
  const at = outline.map((o): Point => {
    let x = 0;
    let y = 0;
    for (const k of o) {
      x += corners[2 * k];
      y += corners[2 * k + 1];
    }
    return [Math.round(x / 6), Math.round(y / 6)];
  });

  // Numbered from the top left, as other maps are.
  const order = all.slice().sort((a, b) => at[a][1] - at[b][1] || at[a][0] - at[b][0] || a - b);
  const id = new Array<number>(n);
  order.forEach((i, k) => {
    id[i] = k;
  });
  const both = (single ? [all] : [...groups, ...groups.map((g) => g.map(twin))]).map((g) =>
    g.map((i) => id[i]).sort((a, b) => a - b),
  );
  const rank = both.map((_, r) => r).sort((a, b) => both[a][0] - both[b][0]);
  const name = namer(d);
  const regions: TerritoryRegion[] = rank.map((r, k) => ({
    name: w.names[k] ?? name('region'),
    territories: both[r],
  }));
  const regionOf = new Array<number>(n);
  regions.forEach((r, k) => {
    for (const i of r.territories) regionOf[i] = k;
  });
  const territories = order.map(
    (i, k): Territory => ({
      name: name(pass[i] ? 'pass' : high[i] ? 'mountain' : harbor[i] ? 'coast' : 'plain'),
      at: at[i],
      region: regionOf[k],
      terrain: high[i] ? 'mountain' : 'plain',
      coast: coast[i],
      pass: pass[i],
      harbor: harbor[i],
      outline: outline[i],
    }),
  );
  // The lower half, or the left one when both lie level.
  let tilt = 0;
  for (const i of half) tilt += at[i][1] - at[i + h][1] + (at[i + h][0] - at[i][0]) * 0.25;
  const lower = half.map((i) => id[tilt >= 0 ? i : i + h]).sort((a, b) => a - b);
  const borders: TerritoryBorder[] = [];
  for (const a of all)
    for (const b of land[a])
      if (b > a)
        borders.push({
          a: Math.min(id[a], id[b]),
          b: Math.max(id[a], id[b]),
          kind: river.has(edgeKey(a, b)) ? 'river' : 'open',
        });
  for (const [a, b] of sea)
    borders.push({ a: Math.min(id[a], id[b]), b: Math.max(id[a], id[b]), kind: 'sea' });
  borders.sort((p, q) => p.a - q.a || p.b - q.b);

  const sizes = groups.map((g) => g.length);
  const spread = Math.max(...sizes) - Math.min(...sizes);
  const off = Math.abs(ratio - w.aspect) / w.aspect;
  // Long thin chains leave little choice of where to go.
  let edges = 0;
  let tips = 0;
  for (const i of half) {
    edges += land[i].length;
    if (near[i].length < 2) tips++;
  }
  const thin =
    shape === 'ring'
      ? 0
      : Math.max(0, (shape === 'islands' ? 2.4 : shape === 'isthmus' ? 2.9 : 3.1) - edges / h);
  const score =
    10 -
    off * 10 -
    spread * 0.8 -
    Math.abs(R - wanted) * 2 -
    (streams - rivers) * 1.5 -
    (passes || !w.passes || shape === 'islands' ? 0 : 1.5) -
    (pass.some(Boolean) || !w.passes || n < 8 || single ? 0 : 2) -
    thin * 6 -
    sea.reduce((s, [a, b]) => s + Math.max(0, gap(mid[a], mid[b]) - 2.8), 0) * 1.5 -
    // Sprawling maps draw small.
    (shape === 'islands' || shape === 'isthmus'
      ? Math.max(0, ((x1 - x0) * (y1 - y0)) / n - (shape === 'islands' ? 3.2 : 2.1)) * 3
      : 0) -
    tips -
    peaks;
  return {
    map: {
      shape,
      width: Math.round(lw * kx),
      height: Math.round(lh * ky),
      territories,
      borders,
      regions,
      corners,
      twins: order.map((i) => id[twin(i)]),
      half: lower,
    },
    score,
  };
}

/**
 * Makes a map of irregular territories grouped into regions, with coasts,
 * mountains, rivers along borders, narrow passes, and crossings over the sea.
 * Every territory can be reached. Call it in `setup` and keep the result in
 * state. `territoryGraph` reads it and `<Grid map={map}>` draws it.
 */
export function territoryMap(random: Random, o: TerritoryOptions = {}): TerritoryMap {
  const count = whole(o.count, 20, 6, 48);
  const offered = (typeof o.shape === 'string' ? [o.shape] : (o.shape ?? [])).filter((s) =>
    SHAPES.includes(s),
  );
  const shape = random.pick(offered.length ? offered : SHAPES);
  const w: Want = {
    count,
    regions: whole(o.regions, Math.max(2, Math.round(count / 4.5)), 1, Math.floor(count / 2)),
    shape,
    aspect: clamp(Number.isFinite(o.aspect) ? o.aspect! : 1.4, 0.5, 2),
    mountains: clamp(Number.isFinite(o.mountains) ? o.mountains! : 0.2, 0, 0.6),
    rivers: whole(o.rivers, Math.max(1, Math.round(count / 8)), 0, 8),
    crossings: whole(o.crossings, 2, 0, 8),
    harbors: whole(o.harbors, Math.max(2, Math.round(count / 6)), 0, count),
    names: o.names ?? [],
    passes: o.passes !== false,
    front: whole(o.front, 1, 1, Math.floor(count / 2)),
    landFront: whole(o.landFront, 0, 0, Math.ceil(count / 4)),
  };
  const d = dice(random.int(1, 2147483646));
  if (o.symmetry === 'half-turn') {
    w.count = Math.ceil(count / 2) * 2;
    return generate<Made>(random, {
      // Larger maps cost more a try and seldom score `enough`.
      tries: w.count <= 16 ? 8 : 4,
      make: (r) => buildTwins(w, r, d, true),
      score: (m) => m.score,
      enough: 7.5,
      fallback: () => {
        for (let k = 1; k < 40; k++) {
          const m = buildTwins(w, random, k < 8 ? d : dice(k * 7919), false);
          if (m) return m;
        }
        for (let k = w.landFront - 1; k > 0; k--) {
          const m = buildTwins({ ...w, landFront: k }, random, dice(k), false);
          if (m) return m;
        }
        return buildTwins({ ...w, front: 1, landFront: 0 }, random, dice(1), false)!;
      },
    }).map;
  }
  return generate<Made>(random, {
    tries: 3,
    make: (r) => build(w, r, d, true),
    score: (m) => m.score,
    enough: 6.5,
    fallback: () => {
      for (let k = 0; k < 6; k++) {
        const m = build(w, random, d, false);
        if (m) return m;
      }
      return build({ ...w, shape: 'mainland' }, random, d, false)!;
    },
  }).map;
}

/** Reads a `TerritoryMap`. Works with `flood` and `routes`. */
export interface TerritoryGraph extends FloodBoard {
  readonly map: TerritoryMap;
  readonly cells: number[];
  isCell(i: unknown): i is number;
  /** What lies between two joined territories, or null. */
  border(a: number, b: number): TerritoryBorderKind | null;
  /** Territories joined by land. */
  byLand(i: number): number[];
  /** The one owner of every territory in a region, or null. */
  holder<T>(region: number, owner: (i: number) => T | null | undefined): T | null;
  /** The territory at a point of the map, or -1. */
  at(x: number, y: number): number;
  /** Pairs the territories of a symmetric map as `symmetry()` pairs a grid's. Null on other maps. */
  readonly symmetry: TerritorySymmetry | null;
}

/** The `Symmetry` of a territory map, which pairs its borders too. */
export interface TerritorySymmetry extends Symmetry {
  /**
   * The borders between the two halves, by land and sea. These are the map's
   * own borders, so setting `kind` to `'river'` on each draws a river along the join.
   */
  readonly front: readonly TerritoryBorder[];
  /**
   * The map's border that matches the one between `a` and `b`, or the one
   * given. A border between a territory and its twin matches itself. Null
   * when there is none.
   */
  twinBorder(a: number, b: number): TerritoryBorder | null;
  twinBorder(border: TerritoryBorder): TerritoryBorder | null;
}

function twinsOf(
  map: TerritoryMap,
  twin: readonly number[],
  half: readonly number[],
): TerritorySymmetry {
  const size = map.territories.length;
  const key = (a: number, b: number) => (a < b ? a * size + b : b * size + a);
  const edges = new Map<number, TerritoryBorder>();
  const inside = new Set(half);
  const front: TerritoryBorder[] = [];
  for (const e of map.borders) {
    edges.set(key(e.a, e.b), e);
    if (inside.has(e.a) !== inside.has(e.b)) front.push(e);
  }
  return {
    front,
    twinBorder(a: number | TerritoryBorder, b?: number) {
      const [x, y] = typeof a === 'number' ? [a, b!] : [a.a, a.b];
      const [p, q] = [twin[x], twin[y]];
      return p === undefined || q === undefined ? null : (edges.get(key(p, q)) ?? null);
    },
    twin: (i) => twin[i] ?? -1,
    half,
    axis: [],
    both(cells) {
      const seen = new Uint8Array(twin.length);
      const out: number[] = [];
      for (const i of cells)
        for (const j of [i, twin[i] ?? -1])
          if (j >= 0 && j < twin.length && !seen[j]) {
            seen[j] = 1;
            out.push(j);
          }
      return out;
    },
    copy(values) {
      const out = values.slice();
      for (const i of half) out[twin[i]] = values[i];
      return out;
    },
  };
}

const graphs = new WeakMap<TerritoryMap, TerritoryGraph>();

/** Neighbors, borders, and regions of a map. Asking again for the same map is free. */
export function territoryGraph(map: TerritoryMap): TerritoryGraph {
  const known = graphs.get(map);
  if (known) return known;
  const size = map.territories.length;
  const cells = map.territories.map((_, i) => i);
  const near = cells.map((): number[] => []);
  const dry = cells.map((): number[] => []);
  const kinds = new Map<number, TerritoryBorder>();
  for (const e of map.borders) {
    const { a, b, kind } = e;
    near[a].push(b);
    near[b].push(a);
    if (kind !== 'sea') {
      dry[a].push(b);
      dry[b].push(a);
    }
    kinds.set(a * size + b, e);
    kinds.set(b * size + a, e);
  }
  const isCell = (i: unknown): i is number =>
    Number.isInteger(i) && (i as number) >= 0 && (i as number) < size;
  const g: TerritoryGraph = {
    map,
    size,
    cells,
    isCell,
    symmetry: map.twins
      ? twinsOf(map, map.twins, map.half ?? cells.filter((i) => i < map.twins![i]))
      : null,
    neighbors: (i) => near[i] ?? [],
    byLand: (i) => dry[i] ?? [],
    border: (a, b) => (isCell(a) && isCell(b) ? (kinds.get(a * size + b)?.kind ?? null) : null),
    holder(region, owner) {
      const list = map.regions[region]?.territories;
      if (!list?.length) return null;
      const first = owner(list[0]);
      if (first === null || first === undefined) return null;
      for (const i of list) if (owner(i) !== first) return null;
      return first;
    },
    at(x, y) {
      for (const i of cells) {
        const o = map.territories[i].outline.map(
          (k): Point => [map.corners[2 * k], map.corners[2 * k + 1]],
        );
        if (inPolygon(o, x, y)) return i;
      }
      return -1;
    },
  };
  graphs.set(map, g);
  return g;
}

/** How `dealTerritories` shares out a map. */
export interface DealTerritoriesOptions {
  /** Territories each seat gets. Defaults to an equal share of the whole map. */
  each?: number;
  /** Whether a seat's territories lie together. Defaults to true. */
  together?: boolean;
  /**
   * Steps between the nearest territories of any two seats, where neighbors
   * are 1 apart. A number is the least, and `[least, most]` is a range to aim
   * for. When the map has no room for it, as with close matching areas on
   * some rings and islands, the nearest deal found is used. Defaults to far
   * apart.
   */
  gap?: number | readonly [least: number, most: number];
  /**
   * Whether a territory may be dealt. Others stay -1. On a symmetric map a
   * territory and its twin must both fit. With too few, every seat gets fewer.
   */
  fits?(i: number): boolean;
  /**
   * The territory each seat's area grows from, by seat. Leave out a seat or
   * give -1 to have one chosen. A start is dealt even where `fits` refuses
   * it. Two seats on a symmetric map need only one, and the other seat starts
   * on its twin.
   */
  starts?: readonly number[];
}

/** A deal and where each seat's area began. */
export interface TerritoryDeal {
  /** The seat of each territory, or -1. */
  owner: number[];
  /** The territory each seat's area grew from, or -1 when a seat got none. */
  starts: number[];
}

/** How many steps a distance falls short of `gap`, and outside it either way. */
function gapOf(gap: DealTerritoriesOptions['gap']) {
  if (gap === undefined) return null;
  const [least, most] = typeof gap === 'number' ? [gap, Infinity] : gap;
  const short = (d: number) => Math.max(0, least - d);
  return {
    short,
    miss: (d: number) => short(d) + Math.max(0, d - most),
    /** How much farther is better, which stops at the top of a range. */
    pull: (d: number) => (most < Infinity ? 0 : d),
  };
}

/** Deals two seats matching shares of a symmetric map. */
function dealTwins(
  map: TerritoryMap,
  sym: Symmetry,
  share: number,
  together: boolean,
  random: Random,
  o: DealTerritoriesOptions,
): TerritoryDeal {
  const g = territoryGraph(map);
  const ts = map.territories;
  const owner = g.cells.map(() => -1);
  let flip = random.next() < 0.5;
  const give = (list: readonly number[]): TerritoryDeal => {
    for (const i of list) {
      owner[i] = flip ? 1 : 0;
      owner[sym.twin(i)] = flip ? 0 : 1;
    }
    const [a, b] = list.length ? [list[0], sym.twin(list[0])] : [-1, -1];
    return { owner, starts: flip ? [b, a] : [a, b] };
  };
  const inside = new Set(sym.half);
  const seat = [0, 1].find((s) => g.isCell(o.starts?.[s])) ?? -1;
  let fixed = -1;
  if (seat >= 0) {
    const at = o.starts![seat];
    fixed = inside.has(at) ? at : sym.twin(at);
    flip = inside.has(at) === (seat === 1);
  }
  const { fits } = o;
  const half = fits
    ? sym.half.filter((i) => i === fixed || (fits(i) && fits(sym.twin(i))))
    : sym.half.slice();
  if (!half.length) return give([]);
  share = Math.min(share, half.length);
  if (!together) {
    const mixed = random.shuffle(half);
    return give((fixed < 0 ? mixed : [fixed, ...mixed.filter((i) => i !== fixed)]).slice(0, share));
  }
  const all = share >= half.length;
  const aim = gapOf(o.gap);
  const far = g.cells.map((i) => routes(g, i).steps);
  const grow = (s: number) => {
    const mine = [s];
    const taken = new Set([s]);
    while (mine.length < share) {
      let best = -1;
      let top = -Infinity;
      for (const i of half) {
        if (taken.has(i)) continue;
        let touch = 0;
        for (const j of g.neighbors(i))
          if (taken.has(j)) touch += g.border(i, j) === 'sea' ? 0.5 : 1;
        let near = 0;
        if (aim && !all)
          for (const j of mine) near = Math.max(near, aim.short(far[sym.twin(j)][i]));
        const v =
          (touch ? 100 + touch * 2 : 0) -
          far[s][i] * 2 +
          (aim ? -near * 200 : Math.min(9, far[sym.twin(s)][i])) +
          (ts[i].region === ts[s].region ? 3 : 0) -
          (all ? 0 : ts[i].pass ? 6 : ts[i].harbor ? 1.5 : 0) +
          random.next();
        if (v > top) {
          top = v;
          best = i;
        }
      }
      if (best < 0) break;
      mine.push(best);
      taken.add(best);
    }
    return mine;
  };
  if (fixed >= 0) return give(grow(fixed));
  const judge = (mine: number[]) => {
    const taken = new Set(mine);
    const steps = routes(g, mine).steps;
    let apart = 99;
    for (const i of mine) apart = Math.min(apart, steps[sym.twin(i)]);
    if (all) return apart;
    let v = aim
      ? -aim.miss(apart) * 100 + aim.pull(Math.min(apart, 9))
      : Math.min(apart, 5) * 8 - Math.max(0, apart - 6) * 4;
    // Passes, harbors, and whole regions are prizes to take, and one way out is too few.
    for (const i of mine) v -= ts[i].pass ? 20 : ts[i].harbor ? 6 : 0;
    for (const i of half) if (ts[i].pass && steps[i] === 1) v -= 10;
    for (const r of map.regions) {
      const got = r.territories.filter((i) => taken.has(i)).length;
      if (got === r.territories.length) v -= 20;
      else if (got) v += got * 2;
    }
    const ways = g.cells.filter((i) => steps[i] === 1).length;
    v -= ways < 2 ? 12 : ways < 3 ? 4 : 0;
    return v;
  };
  let chosen = grow(half[0]);
  let top = -Infinity;
  const seeds = random.shuffle(half).slice(0, aim ? 24 : 16);
  for (const s of seeds) {
    const mine = grow(s);
    const v = judge(mine) + random.next() * 4;
    if (v > top) {
      top = v;
      chosen = mine;
    }
  }
  return give(chosen);
}

/**
 * Deals territories to seats fairly, returning the seat of each or -1. Seats
 * start far apart, and with `together` each holds one joined area. Two seats
 * on a symmetric map get matching territories.
 */
export function dealTerritories(
  map: TerritoryMap,
  seats: number,
  random: Random,
  options: DealTerritoriesOptions = {},
): number[] {
  return dealTerritoryGroups(map, seats, random, options).owner;
}

/** Deals as `dealTerritories` does and also tells the territory each seat's area grew from. */
export function dealTerritoryGroups(
  map: TerritoryMap,
  seats: number,
  random: Random,
  options: DealTerritoriesOptions = {},
): TerritoryDeal {
  const { each, together = true, fits } = options;
  const g = territoryGraph(map);
  const share = Math.max(1, Math.min(each ?? g.size, Math.floor(g.size / Math.max(1, seats))));
  const owner = g.cells.map(() => -1);
  if (seats < 1) return { owner, starts: [] };
  if (seats === 2 && g.symmetry)
    return dealTwins(map, g.symmetry, share, together, random, options);
  const aim = gapOf(options.gap);
  const fixed: number[] = [];
  for (let s = 0; s < seats; s++) {
    const at = options.starts?.[s];
    fixed.push(g.isCell(at) && !fixed.includes(at) ? at : -1);
  }
  const pinned = fixed.filter((i) => i >= 0);
  const pool = fits ? g.cells.filter((i) => pinned.includes(i) || fits(i)) : g.cells;
  const part = fits ? Math.min(share, Math.floor(pool.length / seats)) : share;
  const done = (starts: number[]): TerritoryDeal => ({
    owner,
    starts: fixed.map((_, s) => starts[s] ?? -1),
  });
  if (!pool.length) return done([]);
  if (!together) {
    const starts = fixed.slice();
    const has = fixed.map((i) => (i >= 0 ? 1 : 0));
    fixed.forEach((i, s) => {
      if (i >= 0) owner[i] = s;
    });
    let k = 0;
    for (const i of random.shuffle(pool)) {
      if (owner[i] >= 0) continue;
      while (k < part * seats && has[k % seats] >= part) k++;
      if (k >= part * seats) break;
      const s = k++ % seats;
      owner[i] = s;
      has[s]++;
      if (starts[s] < 0) starts[s] = i;
    }
    return done(starts);
  }
  const far = g.cells.map((i) => routes(g, i).steps);
  // Room for each area to grow between two starts.
  const room = Math.ceil(Math.sqrt(part)) - 1;
  const off = (d: number) => (aim ? aim.miss(Math.max(1, d - room)) : 0);
  // Tries several spreads and keeps the one whose starts lie farthest apart.
  const starts =
    pinned.length === seats
      ? fixed
      : generate<number[]>(random, {
          tries: 12,
          make: (r) => {
            const out = pinned.length ? pinned.slice() : [r.pick(pool)];
            while (out.length < seats) {
              let best = -1;
              let top = aim ? -Infinity : -1;
              for (const i of pool) {
                let low = Infinity;
                for (const s of out) low = Math.min(low, far[s][i]);
                if (low <= 0) continue;
                const v =
                  (aim ? -off(low) * 10 + aim.pull(low) * 0.2 : low) +
                  r.next() * 1.5 +
                  Math.min(g.neighbors(i).length, 4) * 0.3;
                if (v > top) {
                  top = v;
                  best = i;
                }
              }
              if (best < 0) break;
              out.push(best);
            }
            return out;
          },
          score: (out) => {
            let low = 99;
            let sum = 0;
            out.forEach((a, x) => {
              for (let y = x + 1; y < out.length; y++) {
                low = Math.min(low, far[a][out[y]]);
                sum += far[a][out[y]];
              }
            });
            return aim ? -off(low) * 10000 + aim.pull(low * 100 + sum) : low * 100 + sum;
          },
          fallback: () => pool.slice(0, seats),
        });
  let placed = starts;
  if (pinned.length && pinned.length < seats) {
    const rest = starts.slice(pinned.length);
    placed = fixed.map((i) => (i >= 0 ? i : (rest.shift() ?? -1)));
  }
  placed.forEach((i, s) => {
    if (i >= 0) owner[i] = s;
  });
  for (let k = 1; k < part; k++)
    for (let s = 0; s < placed.length; s++) {
      if (placed[s] < 0) continue;
      let best = -1;
      let top = -Infinity;
      const rivals = aim ? g.cells.filter((i) => owner[i] >= 0 && owner[i] !== s) : [];
      for (const i of pool) {
        if (owner[i] >= 0) continue;
        let touch = 0;
        for (const j of g.neighbors(i))
          if (owner[j] === s) touch += g.border(i, j) === 'sea' ? 0.5 : 1;
        let other = 9;
        for (let t = 0; t < placed.length; t++)
          if (t !== s && placed[t] >= 0) other = Math.min(other, far[placed[t]][i]);
        let near = 0;
        if (aim) for (const j of rivals) near = Math.max(near, aim.short(far[j][i]));
        const v =
          (touch ? 100 + touch * 2 : 0) -
          far[placed[s]][i] * 2 +
          (aim ? aim.pull(other) - near * 200 : other) +
          (map.territories[i].region === map.territories[placed[s]].region ? 1.5 : 0) +
          random.next();
        if (v > top) {
          top = v;
          best = i;
        }
      }
      if (best < 0) continue;
      owner[best] = s;
    }
  return done(placed);
}
