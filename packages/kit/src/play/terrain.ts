// Seeded tile terrain: noise, land and water, biomes, and fair starts. Like
// `generate`, which it builds on, it uses only the `Random` it is given and
// exactly rounded arithmetic.
import type { Random } from '../api';
import { type FloodBoard, flood, routes } from './flood';
import { generate, scatter } from './generate';
import type { Dir } from './grid';

/** What terrain needs of a board: a `grid` or a `hexGrid`. */
export interface TerrainBoard {
  readonly size: number;
  readonly cells: readonly number[];
  /** Only a `grid` has this. */
  readonly cols?: number;
  row(cell: number): number;
  col(cell: number): number;
  neighbors(cell: number, dirs?: readonly Dir[]): number[];
  distance(a: number, b: number): number;
}

export interface NoiseOptions {
  /** About how many cells one patch spans. Defaults to a third of the board. */
  scale?: number;
  /** Layers of finer detail, from 1 to 4. Defaults to 2. */
  layers?: number;
}

interface TerrainFrame {
  x: number[];
  y: number[];
  w: number;
  h: number;
}

function terrainFrame(b: TerrainBoard): TerrainFrame {
  const x: number[] = [];
  const y: number[] = [];
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let d = -Infinity;
  const hex = b.cols === undefined;
  for (let i = 0; i < b.size; i++) {
    const row = b.row(i);
    x.push(hex ? b.col(i) + row / 2 : b.col(i));
    y.push(hex ? row * 0.875 : row);
    l = Math.min(l, x[i]);
    r = Math.max(r, x[i]);
    t = Math.min(t, y[i]);
    d = Math.max(d, y[i]);
  }
  for (let i = 0; i < b.size; i++) {
    x[i] -= l;
    y[i] -= t;
  }
  return { x, y, w: b.size ? r - l : 0, h: b.size ? d - t : 0 };
}

function terrainHash(seed: number, x: number, y: number) {
  let h = Math.imul(seed ^ Math.imul(x, 374761393), 668265263) ^ Math.imul(y, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function terrainNoise(random: Random, f: TerrainFrame, o: NoiseOptions): number[] {
  const scale = Math.max(1, o.scale ?? Math.max(3, Math.min(f.w, f.h) / 3));
  const layers = Math.max(1, Math.min(4, Math.round(o.layers ?? 2)));
  const n = f.x.length;
  const out: number[] = new Array(n).fill(0);
  let weight = 1;
  let size = scale;
  for (let k = 0; k < layers; k++) {
    const seed = random.int(0, 0x7fffffff);
    const ox = random.next();
    const oy = random.next();
    for (let i = 0; i < n; i++) {
      const px = f.x[i] / size + ox;
      const py = f.y[i] / size + oy;
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      let u = px - cx;
      let v = py - cy;
      u = u * u * (3 - 2 * u);
      v = v * v * (3 - 2 * v);
      const a = terrainHash(seed, cx, cy);
      const b = terrainHash(seed, cx + 1, cy);
      const c = terrainHash(seed, cx, cy + 1);
      const d = terrainHash(seed, cx + 1, cy + 1);
      const top = a + (b - a) * u;
      const low = c + (d - c) * u;
      out[i] += (top + (low - top) * v) * weight;
    }
    weight /= 2;
    size /= 2;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of out) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const span = hi - lo || 1;
  for (let i = 0; i < n; i++) out[i] = (out[i] - lo) / span;
  return out;
}

/**
 * Smooth noise over a board, one value from 0 to 1 per cell. Nearby cells
 * have similar values, so cutting it at a threshold gives patches.
 */
export function noiseField(random: Random, board: TerrainBoard, o: NoiseOptions = {}): number[] {
  return terrainNoise(random, terrainFrame(board), o);
}

function terrainLinked(b: TerrainBoard, dirs?: readonly Dir[]): FloodBoard {
  const near: number[][] = [];
  for (let i = 0; i < b.size; i++) near.push(dirs ? b.neighbors(i, dirs) : b.neighbors(i));
  return { size: b.size, neighbors: (i) => near[i] };
}

function terrainGroups(b: FloodBoard, inside: (cell: number) => boolean): number[][] {
  const seen = new Uint8Array(b.size);
  const out: number[][] = [];
  for (let i = 0; i < b.size; i++) {
    if (seen[i] || !inside(i)) continue;
    const group = [i].concat(flood(b, i, inside));
    for (const j of group) seen[j] = 1;
    out.push(group);
  }
  return out.sort((p, q) => q.length - p.length);
}

/**
 * The separate groups of joined cells that `inside` accepts, largest first,
 * such as the islands of a map. `dirs` sets which neighbors join on a `grid`.
 */
export function landmasses(
  board: TerrainBoard,
  inside: (cell: number) => boolean,
  dirs?: readonly Dir[],
): number[][] {
  return terrainGroups(terrainLinked(board, dirs), inside);
}

export interface FairStartOptions {
  /** Whether a start may stand on this cell. Defaults to any cell. */
  fits?(cell: number): boolean;
  /** What a cell near a start is worth to it. Defaults to 1 where a start fits. */
  worth?(cell: number): number;
  /** How many cells around a start count. Defaults to 2. */
  reach?: number;
  /** Least distance between starts. Defaults to what the board comfortably holds. */
  gap?: number;
  /** Cells kept between a start and the edge of the board. Defaults to 1. */
  inset?: number;
  /** Cells that can be crossed. Every start then lies on the largest joined area. */
  open?(cell: number): boolean;
  /** Which neighbors join on a `grid`, such as `ALL_DIRS`. */
  dirs?: readonly Dir[];
  /** Sets of starts to compare. Defaults to 12. */
  tries?: number;
}

interface TerrainChoice {
  starts: number[];
  score: number;
}

function terrainRim(b: FloodBoard): number[] {
  let most = 0;
  for (let i = 0; i < b.size; i++) most = Math.max(most, b.neighbors(i).length);
  const rim: number[] = [];
  for (let i = 0; i < b.size; i++) if (b.neighbors(i).length < most) rim.push(i);
  return rim;
}

function terrainGap(size: number, count: number) {
  return Math.max(2, Math.round(Math.sqrt(size / Math.max(1, count)) * 0.85));
}

function terrainChoose(
  random: Random,
  b: TerrainBoard,
  linked: FloodBoard,
  count: number,
  o: FairStartOptions,
): TerrainChoice {
  if (count <= 0) return { starts: [], score: 0 };
  const fits = o.fits ?? (() => true);
  const worth = o.worth ?? ((i: number) => (fits(i) ? 1 : 0));
  const reach = o.reach ?? 2;
  const gap = Math.max(1, o.gap ?? terrainGap(b.size, count));
  let pool = b.cells.filter((i) => fits(i) && (!o.open || o.open(i)));
  if (o.open) {
    const open = o.open;
    const area = terrainGroups(linked, open)[0] ?? [];
    const inArea = new Uint8Array(b.size);
    for (const i of area) inArea[i] = 1;
    pool = pool.filter((i) => inArea[i]);
  }
  const inset = o.inset ?? 1;
  if (inset > 0) {
    const { steps } = routes(linked, terrainRim(linked), { most: inset - 1 });
    const kept = pool.filter((i) => steps[i] < 0);
    if (kept.length >= count) pool = kept;
  }
  if (pool.length <= count) return { starts: pool.slice(), score: -Infinity };

  const each = new Float64Array(b.size);
  for (let i = 0; i < b.size; i++) each[i] = worth(i);
  const known = new Float64Array(b.size).fill(Number.NaN);
  const value = (i: number) => {
    if (Number.isNaN(known[i])) {
      let v = each[i];
      for (const j of routes(linked, i, { most: reach, open: o.open }).reached) v += each[j];
      known[i] = v;
    }
    return known[i];
  };
  // Samples keep large boards affordable.
  const sample = pool.length > 160 ? random.shuffle(pool).slice(0, 160) : pool;
  let sum = 0;
  for (const i of sample) sum += value(i);
  const mean = sum / sample.length;
  const unit = Math.max(1, Math.abs(mean));

  const judge = (set: readonly number[]) => {
    let lo = Infinity;
    let hi = -Infinity;
    let near = Infinity;
    for (let p = 0; p < set.length; p++) {
      lo = Math.min(lo, value(set[p]));
      hi = Math.max(hi, value(set[p]));
      for (let q = p + 1; q < set.length; q++) near = Math.min(near, b.distance(set[p], set[q]));
    }
    const spread = count > 1 ? (1.5 * Math.min(near, gap * 1.6)) / gap : 1;
    return spread - (2 * (hi - lo)) / unit + (0.5 * (lo - mean)) / unit;
  };

  const good = sample.filter((i) => value(i) >= mean);
  const from = good.length >= count * 3 ? good : sample;

  const pick = (r: Random, least: number, list: readonly number[]) =>
    scatter(r, count, { from: list, gap: least, apart: b.distance });

  let cramped = false;
  const best = generate<TerrainChoice>(random, {
    tries: o.tries ?? 12,
    make(r) {
      const starts = pick(r, gap, from);
      return starts.length < count ? null : { starts, score: judge(starts) };
    },
    score: (c) => c.score,
    fallback() {
      for (let least = gap; ; least--) {
        const starts = pick(random, Math.max(1, least), pool);
        if (starts.length === count || least <= 1) {
          cramped = least < gap;
          return { starts, score: judge(starts) };
        }
      }
    },
  });

  // Nudges each start to a better neighbor.
  const allowed = new Uint8Array(b.size);
  for (const i of pool) allowed[i] = 1;
  const starts = best.starts.slice();
  let score = judge(starts);
  for (let round = 0; round < 2; round++)
    for (let k = 0; k < starts.length; k++) {
      let at = starts[k];
      for (const j of linked.neighbors(at)) {
        if (!allowed[j] || starts.includes(j)) continue;
        if (starts.some((s, m) => m !== k && b.distance(s, j) < gap)) continue;
        starts[k] = j;
        const s = judge(starts);
        if (s > score) [at, score] = [j, s];
      }
      starts[k] = at;
    }
  return { starts, score: cramped ? score - 10 : score };
}

/**
 * Chooses `count` starting cells far apart whose surroundings are worth about
 * the same. Closes the `gap` when they don't fit, and returns fewer only when
 * too few cells fit.
 */
export function fairStarts(
  random: Random,
  board: TerrainBoard,
  count: number,
  o: FairStartOptions = {},
): number[] {
  return terrainChoose(random, board, terrainLinked(board, o.dirs), count, o).starts;
}

/** The kinds of cell `terrain` makes unless given others. */
export type BiomeId = 'water' | 'plain' | 'forest' | 'mountain';

/** One kind of land. */
export interface Biome<B extends string = string> {
  id: B;
  /** Share of the land, from 0 to 1. The last biome takes what is left. */
  share?: number;
  /** Where it gathers. Defaults to `wet`. `cold` is toward the top. */
  on?: 'high' | 'low' | 'wet' | 'dry' | 'cold' | 'warm';
  /** What a cell is worth near a start. Defaults to 1, or 0 when `blocked`. */
  worth?: number;
  /** Nobody can cross it. Starts avoid it and paths go around it. */
  blocked?: boolean;
}

export interface TerrainOptions<B extends string = BiomeId> {
  /** One landmass, several islands, or land with lakes. Defaults to `continent`. */
  shape?: 'continent' | 'islands' | 'lakes';
  /** Share of the board under water, from 0 to 0.9. Defaults by shape. */
  sea?: number;
  /** The id given to water. Defaults to `water`. */
  water?: B;
  /** Kinds of land, each claiming its share in turn. Defaults to mountain, forest, plain. */
  biomes?: readonly Biome<B>[];
  /** How many islands for the `islands` shape. Defaults to one per start and two more. */
  islands?: number;
  /** How many fair starts to place. Defaults to 0. */
  starts?: number;
  /** Least distance between starts. */
  gap?: number;
  /** Cells around a start that count toward fairness. Defaults to 2. */
  reach?: number;
  /** Joins every start by land. On unless the shape is `islands`. */
  joined?: boolean;
  /** Biomes every start has beside it, such as `['forest', 'forest']`. */
  home?: readonly B[];
  /** Which neighbors join on a `grid`, such as `ALL_DIRS`. */
  dirs?: readonly Dir[];
  /** Maps to compare. Defaults to 3. */
  tries?: number;
  /** Whether a finished map will do, on top of the usual checks. */
  playable?(made: Terrain<B>): boolean;
}

/** A generated map as plain data. Keep `tiles` and `starts` in state. */
export interface Terrain<B extends string = BiomeId> {
  /** The biome or water of every cell. */
  tiles: B[];
  /** One starting cell per player, on the last biome. */
  starts: number[];
  /** Groups of joined land, largest first. */
  islands: number[][];
}

const TERRAIN_BIOMES: readonly Biome<BiomeId>[] = [
  { id: 'mountain', share: 0.15, on: 'high' },
  { id: 'forest', share: 0.3, on: 'wet' },
  { id: 'plain' },
];

/** The way from `from` to the nearest of `to` that crosses the least water. */
function terrainBridge(
  b: FloodBoard,
  from: number,
  to: readonly number[],
  cost: (cell: number) => number,
): number[] {
  const far: number[] = new Array(b.size).fill(Infinity);
  const back: number[] = new Array(b.size).fill(-1);
  const buckets: number[][] = [to.slice()];
  for (const i of to) far[i] = 0;
  for (let d = 0; d < buckets.length && far[from] > d; d++)
    for (const i of buckets[d] ?? []) {
      if (far[i] !== d) continue;
      for (const j of b.neighbors(i)) {
        const nd = d + cost(j);
        if (nd >= far[j]) continue;
        far[j] = nd;
        back[j] = i;
        if (!buckets[nd]) buckets[nd] = [];
        buckets[nd].push(j);
      }
    }
  const way: number[] = [];
  if (far[from] < Infinity) for (let i = from; i >= 0; i = back[i]) way.push(i);
  return way;
}

/**
 * Makes a map of water and land biomes on a `grid` or `hexGrid`, with fair
 * starting cells. Call it in `setup` and keep `tiles` and `starts` in state.
 */
export function terrain<B extends string = BiomeId>(
  random: Random,
  board: TerrainBoard,
  o: TerrainOptions<B> = {},
): Terrain<B> {
  const shape = o.shape ?? 'continent';
  const water = o.water ?? ('water' as B);
  const biomes = o.biomes?.length ? o.biomes : (TERRAIN_BIOMES as unknown as readonly Biome<B>[]);
  const base = biomes[biomes.length - 1].id;
  const count = Math.max(0, Math.min(board.size, Math.floor(o.starts ?? 0)));
  const sea = Math.max(
    0,
    Math.min(0.9, o.sea ?? (shape === 'islands' ? 0.5 : shape === 'lakes' ? 0.15 : 0.3)),
  );
  const joined = o.joined ?? shape !== 'islands';
  const reach = o.reach ?? 2;
  const gap = o.gap ?? terrainGap(board.size, count);
  const home = o.home ?? [];
  const linked = terrainLinked(board, o.dirs);
  const frame = terrainFrame(board);
  const cells = board.cells;
  const n = board.size;
  const dry = Math.max(Math.min(n, count), Math.round(n * (1 - sea)));

  const info = new Map<B, Biome<B>>();
  for (const m of biomes) info.set(m.id, m);
  const worth = (t: B) => {
    if (t === water) return 0;
    const m = info.get(t);
    return m?.worth ?? (m?.blocked ? 0 : 1);
  };
  const passable = (t: B) => t !== water && !info.get(t)?.blocked;

  const depth = routes(linked, terrainRim(linked)).steps;
  let deepest = 1;
  for (const d of depth) deepest = Math.max(deepest, d);

  const join = (tiles: B[], starts: readonly number[], cost: (i: number) => number) => {
    if (!joined) return;
    for (let k = 1; k < starts.length; k++)
      for (const i of terrainBridge(linked, starts[k], starts.slice(0, k), cost))
        if (!passable(tiles[i])) tiles[i] = base;
  };

  const finish = (r: Random, tiles: B[], starts: number[]): Terrain<B> => {
    const fixed = new Uint8Array(n);
    for (const s of starts) {
      tiles[s] = base;
      fixed[s] = 1;
    }
    // Gives every start the same surroundings.
    for (const s of starts) {
      const around = routes(linked, s, { most: Math.max(1, reach) }).reached.filter(
        (i) => !fixed[i],
      );
      const close = r.shuffle(around.filter((i) => board.distance(s, i) <= 1));
      const rest = close.concat(r.shuffle(around.filter((i) => board.distance(s, i) > 1)));
      const owed = home.slice();
      for (const i of rest) {
        const k = owed.indexOf(tiles[i]);
        if (k >= 0) {
          owed.splice(k, 1);
          fixed[i] = 1;
        }
      }
      for (const t of owed) {
        const i = rest.find((j) => !fixed[j]);
        if (i === undefined) break;
        tiles[i] = t;
        fixed[i] = 1;
      }
    }
    if (home.some((t) => !passable(t)))
      join(tiles, starts, (i) => (passable(tiles[i]) ? 1 : fixed[i] ? 12 : 3));
    return { tiles, starts, islands: terrainGroups(linked, (i) => tiles[i] !== water) };
  };

  const choose = (r: Random, tiles: B[], anchors: readonly number[]) => {
    const near = (i: number) => anchors.some((a) => board.distance(a, i) <= 1);
    return terrainChoose(r, board, linked, count, {
      fits: (i) => near(i) && passable(tiles[i]),
      worth: (i) => worth(tiles[i]),
      reach,
      gap: o.gap ?? Math.max(1, gap - 1),
      open: joined ? (i) => passable(tiles[i]) : undefined,
      tries: 6,
    });
  };

  const make = (r: Random) => {
    const anchors = terrainChoose(r, board, linked, count, {
      gap,
      reach: 1,
      inset: deepest >= 3 ? 1 + (deepest >= 5 ? 1 : 0) : 0,
      tries: 6,
    }).starts;

    const noise = terrainNoise(r, frame, {});
    const height: number[] = new Array(n);
    let cores: number[] = anchors.slice();
    if (shape === 'islands') {
      const want = Math.max(1, o.islands ?? count + 2);
      const room = Math.max(2, terrainGap(n, want));
      const inner = cells.filter((i) => depth[i] >= 1 || deepest < 2);
      cores = cores.concat(
        scatter(r, Math.max(0, want - cores.length), {
          from: inner,
          gap: room,
          apart: board.distance,
          taken: cores,
        }),
      );
    }
    const radius = Math.max(1.5, Math.sqrt(dry / Math.max(1, cores.length)) * 0.75);
    let second = Infinity;
    const away = (i: number) => {
      let d = Infinity;
      second = Infinity;
      for (const c of cores) {
        const dx = frame.x[i] - frame.x[c];
        const dy = frame.y[i] - frame.y[c];
        const e = Math.sqrt(dx * dx + dy * dy);
        if (e < d) [d, second] = [e, d];
        else if (e < second) second = e;
      }
      return d;
    };
    for (const i of cells) {
      const edge = depth[i] / deepest;
      let h = noise[i];
      if (shape === 'islands') {
        const d = away(i);
        // Sinks the ground halfway between two islands to keep a channel.
        const channel = Math.max(0, 1 - (second - d) / 1.5);
        h = 0.4 * h + 0.9 * Math.max(0, 1 - d / (radius * 1.6)) - 0.6 * channel;
      } else {
        h += shape === 'lakes' ? 0.35 * (1 - edge) : 0.6 * edge;
        if (cores.length) h += 0.5 * Math.max(0, 1 - away(i) / (reach + 1.5));
      }
      height[i] = h;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of height) {
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    for (const i of cells) height[i] = (height[i] - lo) / (hi - lo || 1);

    const order = cells.slice().sort((p, q) => height[q] - height[p] || p - q);
    const land = order.slice(0, dry);
    const tiles: B[] = new Array(n).fill(water);
    for (const i of land) tiles[i] = base;

    const wet = terrainNoise(r, frame, { scale: Math.max(2, Math.min(frame.w, frame.h) / 4) });
    const chill = terrainNoise(r, frame, {});
    const rough = terrainNoise(r, frame, { scale: 2.5, layers: 1 });
    const high = (i: number) => 0.55 * height[i] + 0.45 * rough[i];
    const cold = (i: number) => 0.6 * (1 - frame.y[i] / (frame.h || 1)) + 0.4 * chill[i];
    let left = land;
    for (let k = 0; k < biomes.length - 1; k++) {
      const m = biomes[k];
      const take = Math.min(left.length, Math.round(land.length * (m.share ?? 0)));
      if (take <= 0) continue;
      const on = m.on ?? 'wet';
      const key = (i: number) =>
        on === 'high'
          ? high(i)
          : on === 'low'
            ? -high(i)
            : on === 'wet'
              ? wet[i]
              : on === 'dry'
                ? -wet[i]
                : on === 'cold'
                  ? cold(i)
                  : -cold(i);
      const sorted = left.slice().sort((p, q) => key(q) - key(p) || p - q);
      for (let j = 0; j < take; j++) tiles[sorted[j]] = m.id;
      left = sorted.slice(take);
    }

    // Clears ground at each anchor and joins them before choosing.
    for (const a of anchors) tiles[a] = base;
    join(tiles, anchors, (i) =>
      passable(tiles[i]) ? 1 : tiles[i] === water ? 4 + Math.round((1 - height[i]) * 4) : 3,
    );
    const c = choose(r, tiles, anchors);
    if (c.starts.length < count) return null;
    const made = finish(r, tiles, c.starts);
    const merged = shape === 'islands' && made.islands.length < 2 ? 5 : 0;
    return { made, score: c.score - merged };
  };

  const fallback = (): Terrain<B> => {
    const tiles: B[] = new Array(n).fill(base);
    const starts = terrainChoose(random, board, linked, count, { gap, reach: 1 }).starts;
    return finish(random, tiles, starts);
  };

  return generate<{ made: Terrain<B>; score: number }>(random, {
    tries: o.tries ?? 3,
    make,
    playable: ({ made }) => !o.playable || o.playable(made),
    score: (c) => c.score,
    fallback: () => ({ made: fallback(), score: 0 }),
  }).made;
}
