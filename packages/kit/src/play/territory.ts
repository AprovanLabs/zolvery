// Seeded maps of irregular territories grouped into regions, with coasts,
// mountains, rivers, narrow passes, and crossings over the sea. Built on the
// helpers in generate.ts, with the same exactly rounded arithmetic.
import type { Random } from '../api';
import { type FloodBoard, flood, routes } from './flood';
import { distanceToPath, generate, randomLoop, scatter } from './generate';
import { inPolygon, type Point } from './physics';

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

// Names

const HEADS =
  'Ash Bel Cor Dun Elm Fen Gar Hal Ith Kel Lor Mar Nor Oak Pel Quin Ros Sel Tam Ul Ver Wil Yor Brin Cal Dor Esk Fal Glen Holl Iver Jun Kes Lin Mor Nim Orr Pen Ril Sor Tor Wes'.split(
    ' ',
  );
const TAILS: Record<string, string[]> = {
  plain: ['ford', 'dale', 'mere', 'wick', 'by', 'stead', 'holm', 'vale', 'ley', 'ton'],
  mountain: ['fell', 'crag', 'tor', 'horn', 'pike', 'scar'],
  coast: ['haven', 'mouth', 'ness', 'port', 'cove', 'strand', 'quay'],
  pass: ['gate', 'gap', 'narrows', 'bridge', 'way'],
  region: ['mark', 'land', 'reach', 'wold', 'shire', 'moor', 'march', 'fold'],
};

function namer(d: Dice) {
  const used = new Set<string>();
  let h = roll(d, HEADS.length);
  return (kind: string) => {
    const tails = TAILS[kind];
    for (let tries = 0; ; tries++) {
      // Seven shares no factor with the number of heads, so each comes up in turn.
      h = (h + 7) % HEADS.length;
      const name = HEADS[h] + tails[roll(d, tails.length)];
      if (!used.has(name) || tries > 60) {
        used.add(name);
        return name;
      }
    }
  };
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
  const mostPasses = Math.max(1, Math.round(n / 10));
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
  if (!passes && n >= 8) {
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
  const inland = (i: number) => land[i].length + (coast[i] ? 0 : 2) + d() * 2.5;
  const starts = scatter(random, Math.ceil(peaks / 3) + 2, {
    from: all,
    gap: 2.6,
    apart: (a, b) => gap(mid[a], mid[b]),
    fits: (i) => !pass[i] && land[i].length >= (n < 12 ? 2 : 3),
  }).sort((a, b) => inland(b) - inland(a));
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
    (passes ? 0 : 1.5) -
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
  };
  const d = dice(random.int(1, 2147483646));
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
  const kinds = new Map<number, TerritoryBorderKind>();
  for (const { a, b, kind } of map.borders) {
    near[a].push(b);
    near[b].push(a);
    if (kind !== 'sea') {
      dry[a].push(b);
      dry[b].push(a);
    }
    kinds.set(a * size + b, kind);
    kinds.set(b * size + a, kind);
  }
  const isCell = (i: unknown): i is number =>
    Number.isInteger(i) && (i as number) >= 0 && (i as number) < size;
  const g: TerritoryGraph = {
    map,
    size,
    cells,
    isCell,
    neighbors: (i) => near[i] ?? [],
    byLand: (i) => dry[i] ?? [],
    border: (a, b) => (isCell(a) && isCell(b) ? (kinds.get(a * size + b) ?? null) : null),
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
}

/**
 * Deals territories to seats fairly, returning the seat of each or -1. Seats
 * start far apart, and with `together` each holds one joined area.
 */
export function dealTerritories(
  map: TerritoryMap,
  seats: number,
  random: Random,
  { each, together = true }: DealTerritoriesOptions = {},
): number[] {
  const g = territoryGraph(map);
  const share = Math.max(1, Math.min(each ?? g.size, Math.floor(g.size / Math.max(1, seats))));
  const owner = g.cells.map(() => -1);
  if (seats < 1) return owner;
  if (!together) {
    random.shuffle(g.cells).forEach((i, k) => {
      if (k < share * seats) owner[i] = k % seats;
    });
    return owner;
  }
  const far = g.cells.map((i) => routes(g, i).steps);
  // Tries several spreads and keeps the one whose starts lie farthest apart.
  const starts = generate<number[]>(random, {
    tries: 12,
    make: (r) => {
      const out = [r.pick(g.cells)];
      while (out.length < seats) {
        let best = -1;
        let top = -1;
        for (const i of g.cells) {
          let low = Infinity;
          for (const s of out) low = Math.min(low, far[s][i]);
          if (low <= 0) continue;
          const v = low + r.next() * 1.5 + Math.min(g.neighbors(i).length, 4) * 0.3;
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
      return low * 100 + sum;
    },
    fallback: () => g.cells.slice(0, seats),
  });
  starts.forEach((i, s) => {
    owner[i] = s;
  });
  for (let k = 1; k < share; k++)
    for (let s = 0; s < starts.length; s++) {
      let best = -1;
      let top = -Infinity;
      for (const i of g.cells) {
        if (owner[i] >= 0) continue;
        let touch = 0;
        for (const j of g.neighbors(i))
          if (owner[j] === s) touch += g.border(i, j) === 'sea' ? 0.5 : 1;
        let other = 9;
        for (let t = 0; t < starts.length; t++)
          if (t !== s) other = Math.min(other, far[starts[t]][i]);
        const v =
          (touch ? 100 + touch * 2 : 0) -
          far[starts[s]][i] * 2 +
          other +
          (map.territories[i].region === map.territories[starts[s]].region ? 1.5 : 0) +
          random.next();
        if (v > top) {
          top = v;
          best = i;
        }
      }
      if (best < 0) continue;
      owner[best] = s;
    }
  return owner;
}
