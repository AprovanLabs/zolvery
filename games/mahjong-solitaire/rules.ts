import {
  dayNumber,
  MAHJONG,
  type MahjongTile,
  type Random,
  type Result,
  refuse,
  type Strength,
  solved,
} from 'zolvery';

/** A place in half tiles. Each tile covers two by two. */
export interface Spot {
  x: number;
  y: number;
  z: number;
}

interface Shape {
  name: string;
  /** Layers from the bottom, each a list of [x, y, columns, rows] blocks in half tiles. */
  layers: number[][][];
}

// Blocks are [left, top, across, down]. Left and top are in half tiles.
const SHAPES: Record<Strength, Shape[]> = {
  easy: [
    {
      name: 'Steps',
      layers: [
        [
          [2, 0, 4, 1],
          [0, 2, 6, 3],
          [2, 8, 4, 1],
        ],
        [[2, 2, 4, 3]],
        [[4, 4, 2, 1]],
      ],
    },
    {
      name: 'Gate',
      layers: [
        [
          [0, 0, 6, 2],
          [0, 4, 2, 3],
          [8, 4, 2, 3],
        ],
        [
          [1, 1, 5, 1],
          [1, 4, 1, 2],
          [9, 4, 1, 2],
        ],
        [[3, 1, 3, 1]],
      ],
    },
  ],
  medium: [
    {
      name: 'Fortress',
      layers: [
        [
          [0, 0, 8, 1],
          [2, 2, 6, 4],
          [0, 10, 8, 1],
        ],
        [[4, 2, 4, 4]],
        [[6, 4, 2, 2]],
      ],
    },
    {
      name: 'Bridge',
      layers: [
        [
          [0, 0, 2, 6],
          [12, 0, 2, 6],
          [4, 4, 4, 2],
        ],
        [
          [1, 2, 1, 4],
          [13, 2, 1, 4],
          [4, 5, 4, 1],
        ],
        [
          [1, 4, 1, 2],
          [13, 4, 1, 2],
          [6, 5, 2, 1],
        ],
      ],
    },
    {
      name: 'Diamond',
      layers: [
        [
          [6, 0, 2, 1],
          [4, 2, 4, 1],
          [2, 4, 6, 1],
          [0, 6, 8, 2],
          [2, 10, 6, 1],
          [4, 12, 4, 1],
          [6, 14, 2, 1],
        ],
        [
          [6, 4, 2, 1],
          [4, 6, 4, 2],
          [6, 10, 2, 1],
        ],
        [[6, 6, 2, 2]],
      ],
    },
  ],
  hard: [
    {
      name: 'Temple',
      layers: [
        [
          [2, 0, 6, 1],
          [0, 2, 8, 6],
          [2, 14, 6, 1],
        ],
        [[2, 2, 6, 6]],
        [[4, 4, 4, 4]],
        [[6, 6, 2, 2]],
      ],
    },
    {
      name: 'Cross',
      layers: [
        [
          [4, 0, 4, 2],
          [0, 4, 8, 4],
          [4, 12, 4, 2],
        ],
        [
          [6, 1, 2, 2],
          [2, 5, 6, 3],
          [6, 11, 2, 2],
        ],
        [[4, 6, 4, 2]],
        [[6, 7, 2, 1]],
      ],
    },
  ],
};

export interface Layout {
  name: string;
  spots: Spot[];
  above: number[][];
  left: number[][];
  right: number[][];
  width: number;
  height: number;
  depth: number;
}

function build(shape: Shape): Layout {
  const spots: Spot[] = [];
  shape.layers.forEach((layer, z) => {
    for (const [x, y, w, h] of layer)
      for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++) spots.push({ x: x + c * 2, y: y + r * 2, z });
  });
  spots.sort((a, b) => a.z - b.z || a.y - b.y || a.x - b.x);
  const near = (test: (b: Spot) => boolean) => spots.flatMap((b, j) => (test(b) ? [j] : []));
  const side = (a: Spot, b: Spot) => a.z === b.z && Math.abs(a.y - b.y) < 2;
  return {
    name: shape.name,
    spots,
    above: spots.map((a) =>
      near((b) => b.z === a.z + 1 && Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2),
    ),
    left: spots.map((a) => near((b) => side(a, b) && b.x === a.x - 2)),
    right: spots.map((a) => near((b) => side(a, b) && b.x === a.x + 2)),
    width: Math.max(...spots.map((s) => s.x)) + 2,
    height: Math.max(...spots.map((s) => s.y)) + 2,
    depth: shape.layers.length,
  };
}

const cache = new Map<string, Layout>();
export const shapesFor = (level: Strength) => SHAPES[level].length;
export function layout(level: Strength, n: number): Layout {
  const key = `${level}${n}`;
  let l = cache.get(key);
  if (!l) {
    l = build(SHAPES[level][n]);
    cache.set(key, l);
  }
  return l;
}

export const KINDS: readonly MahjongTile[] = MAHJONG.kinds;

/** Tiles hold a kind index, or -1 once removed. */
export type Tiles = number[];
export type Pair = [number, number];

const any = (t: Tiles, list: number[]) => {
  for (let i = 0; i < list.length; i++) if (t[list[i]] >= 0) return true;
  return false;
};
export const covered = (l: Layout, t: Tiles, i: number) => any(t, l.above[i]);
export const free = (l: Layout, t: Tiles, i: number) =>
  t[i] >= 0 && !any(t, l.above[i]) && (!any(t, l.left[i]) || !any(t, l.right[i]));

/** Free tiles grouped by kind, keeping only kinds with a match. */
export function groups(l: Layout, t: Tiles): number[][] {
  const by: number[][] = [];
  const out: number[][] = [];
  for (let i = 0; i < t.length; i++) {
    if (!free(l, t, i)) continue;
    const g = by[t[i]];
    if (!g) by[t[i]] = [i];
    else {
      g.push(i);
      if (g.length === 2) out.push(g);
    }
  }
  return out;
}

export function pairs(l: Layout, t: Tiles): Pair[] {
  const out: Pair[] = [];
  for (const g of groups(l, t))
    for (let i = 0; i < g.length; i++)
      for (let j = i + 1; j < g.length; j++) out.push([g[i], g[j]]);
  return out;
}

export const remaining = (t: Tiles) => {
  let n = 0;
  for (const k of t) if (k >= 0) n++;
  return n;
};

/** An order in which the places still filled can be cleared two at a time. */
function clearing(l: Layout, t: Tiles, random: Random): Pair[] | null {
  for (let tries = 0; tries < 12; tries++) {
    const on = t.slice();
    let n = remaining(on);
    const out: Pair[] = [];
    while (n > 0) {
      const open: number[] = [];
      for (let i = 0; i < on.length; i++) if (free(l, on, i)) open.push(i);
      if (open.length < 2) break;
      // Favoring high tiles keeps the stack from ending on a tower.
      const take = () => {
        let k = random.int(0, open.length - 1);
        const o = random.int(0, open.length - 1);
        if (l.spots[open[o]].z > l.spots[open[k]].z) k = o;
        return open.splice(k, 1)[0];
      };
      const a = take();
      const b = take();
      on[a] = on[b] = -1;
      out.push([a, b]);
      n -= 2;
    }
    if (!n) return out;
  }
  return null;
}

/** Fills the places in use with the given kinds, one per pair, so they can be cleared. */
function fill(l: Layout, t: Tiles, kinds: number[], random: Random) {
  const path = clearing(l, t, random);
  if (!path) return null;
  const order = random.shuffle(kinds);
  const tiles = t.slice();
  path.forEach(([a, b], i) => {
    tiles[a] = tiles[b] = order[i];
  });
  return { tiles, path };
}

/** Monday to Sunday. */
const WEEK: Strength[] = ['easy', 'medium', 'medium', 'medium', 'medium', 'hard', 'medium'];
export const levelOfDay = (day: string) => WEEK[(dayNumber(day) + 3) % 7];

interface Table {
  size: Strength;
  shape: number;
  tiles: Tiles;
  /** Pairs removed since the last shuffle. */
  taken: [number, number, number][];
  hints: number;
  hint: Pair | null;
  level: Strength | null;
  over: boolean;
}
export interface State extends Table {
  /** One way to clear the board from where `taken` began. */
  path: Pair[];
}
export type View = Table;

export function start(size: Strength, level: Strength | null, random: Random): State {
  const shape = random.int(0, shapesFor(size) - 1);
  const l = layout(size, shape);
  const count = l.spots.length / 2;
  // Most kinds come in fours, so choosing which pair to take matters.
  const distinct = Math.min(KINDS.length, Math.ceil(count / (size === 'easy' ? 1.5 : 2)));
  const chosen = random.shuffle(KINDS.map((_, i) => i)).slice(0, distinct);
  const kinds = Array.from({ length: count }, (_, i) => chosen[i % distinct]);
  const made = fill(
    l,
    l.spots.map(() => 0),
    kinds,
    random,
  );
  if (!made) throw new Error(`The ${l.name} layout can't be cleared`);
  return {
    size,
    shape,
    tiles: made.tiles,
    path: made.path,
    taken: [],
    hints: 0,
    hint: null,
    level,
    over: false,
  };
}

export const layoutOf = (s: Table) => layout(s.size, s.shape);

const isSpot = (t: Tiles, i: unknown): i is number =>
  Number.isInteger(i) && (i as number) >= 0 && (i as number) < t.length;

export function match(s: State, pair: unknown) {
  if (!Array.isArray(pair) || pair.length !== 2) refuse('Pick two tiles');
  const [a, b] = pair;
  const t = s.tiles;
  if (!isSpot(t, a) || !isSpot(t, b) || a === b) refuse('Pick two tiles');
  const l = layoutOf(s);
  if (t[a] < 0 || t[b] < 0) refuse('That tile is gone');
  if (!free(l, t, a) || !free(l, t, b)) refuse('That tile is blocked');
  if (t[a] !== t[b]) refuse("Those tiles don't match");
  s.taken.push([a, b, t[a]]);
  t[a] = t[b] = -1;
  s.hint = null;
}

function restore(s: State) {
  const [a, b, k] = s.taken.pop()!;
  s.tiles[a] = s.tiles[b] = k;
}

export function undo(s: State) {
  if (!s.taken.length) refuse('Nothing to undo');
  restore(s);
  s.hint = null;
}

export function restart(s: State) {
  if (!s.taken.length) refuse('This is the start of the board');
  while (s.taken.length) restore(s);
  s.hint = null;
}

export function shuffle(s: State, random: Random) {
  const l = layoutOf(s);
  const seen: number[] = [];
  const kinds: number[] = [];
  for (const k of s.tiles) {
    if (k < 0) continue;
    seen[k] = (seen[k] ?? 0) + 1;
    if (seen[k] % 2 === 0) kinds.push(k);
  }
  const made = fill(l, s.tiles, kinds, random);
  if (!made) refuse("These tiles can't be shuffled clear. Undo a few moves.");
  s.tiles = made.tiles;
  s.path = made.path;
  s.taken = [];
  s.hint = null;
  s.hints++;
}

/** How much removing tile `i` opens up. */
function opens(l: Layout, t: Tiles, i: number) {
  const a = l.spots[i];
  let v = a.z * 2;
  for (const j of l.left[i]) if (t[j] >= 0) v += 2;
  for (const j of l.right[i]) if (t[j] >= 0) v += 2;
  return v;
}

/** A sensible pair: take all four of a kind first, then open the board. */
export function advise(l: Layout, t: Tiles): Pair | null {
  let best: Pair | null = null;
  let high = -1;
  const count: number[] = [];
  for (const k of t) if (k >= 0) count[k] = (count[k] ?? 0) + 1;
  for (const g of groups(l, t)) {
    const sorted = g.slice().sort((a, b) => opens(l, t, b) - opens(l, t, a));
    const sure = g.length === count[t[g[0]]] || g.length === 4;
    const v = (sure ? 40 : 0) + opens(l, t, sorted[0]) + opens(l, t, sorted[1]);
    if (v > high) [best, high] = [[sorted[0], sorted[1]], v];
  }
  return best;
}

/** Clears greedily and counts the tiles left. */
function leftover(l: Layout, t: Tiles, n: number, stop: number) {
  const gone: number[] = [];
  while (n > stop) {
    const p = advise(l, t);
    if (!p) break;
    gone.push(p[0], t[p[0]], p[1]);
    t[p[0]] = t[p[1]] = -1;
    n -= 2;
  }
  for (let i = 0; i < gone.length; i += 3) t[gone[i]] = t[gone[i + 2]] = gone[i + 1];
  return n;
}

/** The pair that leaves the fewest tiles after playing on for a while. */
function search(l: Layout, from: Tiles): Pair | null {
  const t = from.slice();
  const n = remaining(t);
  const worth = ([a, b]: Pair) => opens(l, t, a) + opens(l, t, b);
  const options = pairs(l, t)
    .sort((p, q) => worth(q) - worth(p))
    .slice(0, 8);
  const first = advise(l, t);
  if (!first) return null;
  let best = first;
  let low = Infinity;
  for (const p of [first, ...options]) {
    const [a, b] = p;
    const k = t[a];
    t[a] = t[b] = -1;
    const rest = leftover(l, t, n - 2, Math.max(0, n - 24));
    t[a] = t[b] = k;
    if (rest < low) [best, low] = [p, rest];
    if (rest <= Math.max(0, n - 24)) break;
  }
  return best;
}

export function hint(s: State) {
  if (s.hint) return;
  const l = layoutOf(s);
  const t = s.tiles;
  // While play has followed the planned pairs, the next one is known.
  const planned: number[] = [];
  for (const [a, b] of s.path) {
    planned[a] = b;
    planned[b] = a;
  }
  const pick = s.taken.every(([a, b]) => planned[a] === b)
    ? s.path.find(([a, b]) => free(l, t, a) && free(l, t, b))
    : search(l, t);
  if (!pick) refuse('No pairs left');
  s.hint = [pick[0], pick[1]];
  s.hints++;
}

export function see({ path: _, ...v }: State): View {
  return v;
}

export function outcome(s: State): Result | null {
  const n = remaining(s.tiles);
  if (!n) return solved(s.hints, 'Cleared');
  return s.over ? { winners: [], label: `${n} tiles left` } : null;
}
