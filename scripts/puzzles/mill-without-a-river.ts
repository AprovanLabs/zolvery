// Generates Mill Without a River puzzles: shapes terraced land, winds a river
// down it, and builds bridges, mills, and cottages around the river until only
// that river fits. Keeps valleys where the cottages and the slope both matter.
import {
  flood,
  type GridShape,
  generate,
  heightMap,
  makeStream,
  ORTHO,
  type Random,
  routes,
  type Strength,
  streamBanks,
} from 'zolvery';
import {
  type Bridge,
  type Course,
  finished,
  type Mill,
  mirror,
  options,
  read,
  search,
  shapeOf,
  type Valley,
  wheelOf,
  write,
} from '../../games/mill-without-a-river/valley';
import { fill } from './bank';

interface Level {
  rows: number;
  cols: number;
  length: [number, number];
  bends: number;
  /** How ragged the terrace edges are, from 0 to 1. */
  rough: number;
  /** Fewest and most clues. */
  clues: [number, number];
  /** Most of each kind: bridges, mills, pairs. */
  most: [number, number, number];
  /** Bridges and mills built before the cottages. */
  works: [number, number];
  /** The share of other rivers each of those should rule out. */
  aim: number;
  /** Farthest apart two paired cottages stand. */
  reach: number;
  /** Whether the hasty player must fail. */
  fooled: boolean;
  /** Fewest and most wrong turns that lead on a while. */
  lures: [number, number];
  /** Most nodes the solver may try. */
  cap: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: {
    rows: 5,
    cols: 5,
    length: [7, 10],
    bends: 2,
    rough: 0.35,
    clues: [3, 5],
    most: [2, 2, 2],
    works: [2, 3],
    aim: 0.7,
    reach: 4,
    fooled: false,
    lures: [0, 2],
    cap: 150,
  },
  medium: {
    rows: 7,
    cols: 6,
    length: [11, 16],
    bends: 4,
    rough: 0.45,
    clues: [4, 6],
    most: [3, 3, 3],
    works: [2, 4],
    aim: 0.75,
    reach: 5,
    fooled: true,
    lures: [1, 6],
    cap: 400,
  },
  hard: {
    rows: 7,
    cols: 7,
    length: [13, 18],
    bends: 5,
    rough: 0.45,
    clues: [5, 7],
    most: [3, 3, 3],
    works: [4, 5],
    aim: 0.9,
    reach: 6,
    fooled: true,
    lures: [2, 12],
    cap: 700,
  },
};

type Clue =
  | { kind: 0; cells: number[]; mark: number; bridge: Bridge }
  | { kind: 1; cells: number[]; mark: number; mill: Mill }
  | { kind: 2; cells: number[]; mark: number; pair: [number, number] };

const valleyOf = (base: Valley, clues: readonly Clue[]): Valley => ({
  ...base,
  bridges: clues.flatMap((c) => (c.kind === 0 ? [c.bridge] : [])),
  mills: clues.flatMap((c) => (c.kind === 1 ? [c.mill] : [])),
  pairs: clues.flatMap((c) => (c.kind === 2 ? [c.pair] : [])),
});

/**
 * A hasty player: heads for the nearest bridge or wheel still dry, then for
 * the sea, and never looks back.
 */
function hasty(v: Valley): Course {
  const { g, all } = shapeOf(v);
  const c: Course = { ...v, steps: [] };
  const marks = [...v.bridges.map((b) => b.at), ...v.mills.map((m) => wheelOf(v, m))];
  const built = new Set([...v.mills.map((m) => m.at), ...v.pairs.flat()]);
  const down = {
    size: all.size,
    neighbors: (i: number) =>
      i >= g.size
        ? []
        : all.neighbors(i).filter((j) => j >= g.size || v.heights[j] <= v.heights[i]),
  };
  for (;;) {
    const next = options(c);
    if (!next.length) return c;
    const wet = new Set([v.spring, ...c.steps]);
    const head = c.steps.length ? c.steps[c.steps.length - 1] : v.spring;
    const open = (i: number) => !wet.has(i) && !built.has(i);
    const r = routes(down, head, { open });
    const left = marks.filter((m) => !wet.has(m) && r.steps[m] > 0);
    left.sort((a, b) => r.steps[a] - r.steps[b]);
    let pick = -1;
    for (const m of left) {
      const way = r.path(m)!;
      const step = way[way.length - 2];
      if (next.includes(step)) {
        pick = step;
        break;
      }
    }
    if (pick < 0) {
      let best = Infinity;
      for (const j of next) {
        const d = j >= g.size ? 0 : g.rows - g.row(j);
        if (d < best) {
          best = d;
          pick = j;
        }
      }
    }
    c.steps.push(pick);
  }
}

/** Wrong turns off the true river that a player could follow for a few squares. */
function lures(v: Valley, way: readonly number[]): number {
  let n = 0;
  for (let k = 0; k < way.length; k++) {
    const c: Course = { ...v, steps: way.slice(0, k) };
    for (const j of options(c)) {
      if (j === way[k] || j >= v.rows * v.cols) continue;
      // A turn that dies at once fools nobody.
      const r = search(v, 1, 12, { from: [...c.steps, j] });
      if (r.cut) n++;
    }
  }
  return n;
}

function bendsOf(path: readonly number[]): number {
  let n = 0;
  for (let k = 2; k < path.length; k++)
    if (path[k] - path[k - 1] !== path[k - 1] - path[k - 2]) n++;
  return n;
}

/**
 * A winding river from the top row to the bottom row that never climbs and
 * never runs beside itself. Returns its squares, or null when none fits.
 */
function windingRiver(
  g: GridShape,
  h: readonly number[],
  random: Random,
  o: Level,
): number[] | null {
  const one = (r: Random) => {
    const path = makeStream(r, g, { height: h, length: o.length, wander: 0.8, nodes: 400 });
    return path && bendsOf(path) >= o.bends ? path : null;
  };
  return generate<number[] | null>(random, {
    tries: 12,
    make: one,
    score: (p) => {
      const path = p!;
      const cols = path.map((i) => g.col(i));
      const span = Math.max(...cols) - Math.min(...cols);
      // Long straights, zigzags, and rivers hugging an edge look wrong.
      let run = 1;
      let longest = 1;
      for (let k = 2; k < path.length; k++) {
        run = path[k] - path[k - 1] === path[k - 1] - path[k - 2] ? run + 1 : 1;
        longest = Math.max(longest, run);
      }
      const edge = cols.filter((c) => c === 0 || c === g.cols - 1).length;
      const bends = bendsOf(path);
      return (
        span * 1.5 +
        Math.min(bends, path.length / 2.5) -
        Math.max(0, bends - path.length / 2) -
        Math.max(0, longest - 3) * 2 -
        edge * 0.6
      );
    },
    fallback: null,
  });
}

function make(level: Strength, random: Random): string | null {
  const L = LEVELS[level];
  const { g, near } = shapeOf(L);
  const board = { size: g.size, neighbors: (i: number) => near[i] };
  // Three terraces that all drain to the sea along the bottom.
  const heights = heightMap(random, g, {
    shape: 'slope',
    high: 3,
    rough: L.rough,
    cliff: 1,
    drains: true,
  });
  const path = windingRiver(g, heights, random, L);
  if (!path) return null;
  const wet = new Set(path);
  const side = streamBanks(g, path);
  const full = [...path, path[path.length - 1] + g.cols];
  const way = full.slice(1);
  const truth = way.join();
  const base: Valley = {
    rows: g.rows,
    cols: g.cols,
    heights,
    spring: path[0],
    bridges: [],
    mills: [],
    pairs: [],
  };
  const apart = (a: number, b: number) =>
    Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));

  const cands: Clue[] = [];
  for (let k = 1; k < path.length; k++) {
    const d = full[k] - full[k - 1];
    if (d !== full[k + 1] - full[k]) continue;
    const down = Math.abs(d) === g.cols;
    // Both ends of a bridge stand on land.
    if (!down && (g.row(path[k]) === 0 || g.row(path[k]) === g.rows - 1)) continue;
    if (down && (g.col(path[k]) === 0 || g.col(path[k]) === g.cols - 1)) continue;
    cands.push({ kind: 0, cells: [path[k]], mark: path[k], bridge: { at: path[k], down } });
  }
  const dry = g.cells.filter((i) => !wet.has(i));
  for (const i of dry) {
    ORTHO.forEach((d, s) => {
      const w = g.step(i, d);
      if (w >= 0 && wet.has(w) && w !== path[0])
        cands.push({ kind: 1, cells: [i], mark: w, mill: { at: i, side: s } });
    });
  }
  const pairs: Clue[] = [];
  for (const a of dry)
    for (const b of dry) {
      if (side[a] <= 0 || side[b] >= 0) continue;
      const d = apart(a, b);
      // Pairs read best across the valley, neither hugging nor at far ends.
      if (Math.abs(g.row(a) - g.row(b)) > 2 + (level === 'hard' ? 1 : 0)) continue;
      if (d >= (level === 'easy' ? 2 : 3) && d <= L.reach)
        pairs.push({ kind: 2, cells: [a, b], mark: a, pair: [a, b] });
    }
  cands.push(...random.shuffle(pairs).slice(0, 80));

  const breaks = (c: Clue, s: readonly number[], w: Set<number>) => {
    if (c.kind === 0) {
      const k = s.indexOf(c.mark);
      if (k < 0) return true;
      return (Math.abs(s[k] - (k ? s[k - 1] : path[0])) === g.cols) !== c.bridge.down;
    }
    if (c.cells.some((i) => w.has(i))) return true;
    if (c.kind === 1) return !w.has(c.mark);
    return flood(board, c.pair[0], (i) => !w.has(i)).includes(c.pair[1]);
  };

  let chosen: Clue[] = [];
  const count = (kind: number) => chosen.filter((c) => c.kind === kind).length;
  let slack = 2;
  const room = (c: Clue) => {
    if (count(c.kind) >= L.most[c.kind] + (c.kind < 2 ? slack : 0)) return false;
    for (const o of chosen) {
      for (const i of c.cells)
        for (const j of o.cells) {
          if (i === j) return false;
          // Like buildings stand apart.
          if (c.kind === o.kind && apart(i, j) < 2) return false;
        }
      if (c.kind < 2 && o.kind < 2 && c.mark === o.mark) return false;
    }
    return true;
  };
  const one = (v: Valley, cap = L.cap) => {
    const r = search(v, 2, cap);
    return !r.cut && r.found === 1;
  };
  /** A spread of other rivers that fit, each from a search in a different order. */
  const others = (): number[][] | null => {
    const now = valleyOf(base, chosen);
    const r = search(now, 2, 4000);
    if (!r.cut && r.found < 2) return [];
    const alts: number[][] = [];
    const known = new Set([truth]);
    const take = (list: number[][]) => {
      for (const s of list) {
        const key = s.join();
        if (known.has(key)) continue;
        known.add(key);
        alts.push(s);
      }
    };
    take(r.list);
    for (let t = 0; t < 5; t++) {
      const order = Array.from({ length: g.size + g.cols }, () => random.next());
      take(search(now, 4, 800, { order }).list);
    }
    return alts.length ? alts : null;
  };
  const pick = (alts: number[][], kinds: number[], aim: number): Clue | null => {
    const sets = alts.map((s) => new Set([path[0], ...s]));
    let best: Clue | null = null;
    let top = -Infinity;
    for (const c of cands) {
      if (!kinds.includes(c.kind) || !room(c)) continue;
      let kill = 0;
      for (let k = 0; k < alts.length; k++) if (breaks(c, alts[k], sets[k])) kill++;
      if (!kill) continue;
      const score =
        1 - Math.abs(kill / alts.length - aim) + (count(c.kind) ? 0 : 0.4) + random.next() * 0.2;
      if (score > top) {
        top = score;
        best = c;
      }
    }
    return best;
  };

  // Bridges and mills narrow the choice, and cottages settle it.
  const works = random.int(L.works[0], L.works[1]);
  let alts = others();
  for (let k = 0; k < works + 2 && alts?.length; k++) {
    if (k >= 2 && alts.length <= 4) break;
    if (k >= works && alts.length <= 12) break;
    const c = pick(alts, k === 0 ? [0] : k === 1 ? [1] : [0, 1], L.aim);
    if (!c) break;
    chosen.push(c);
    alts = others();
  }
  if (!alts?.length) return null;
  while (alts.length) {
    if (chosen.length > L.clues[1] + 1) return null;
    const c = pick(alts, [2], 1) ?? pick(alts, [0, 1], 1);
    if (!c) return null;
    chosen.push(c);
    alts = others();
    if (!alts) return null;
  }
  if (!count(2)) return null;

  // Drop what isn't needed, then add any kind still missing.
  for (const c of random.shuffle(chosen)) {
    if (count(c.kind) < 2) continue;
    const less = chosen.filter((x) => x !== c);
    if (one(valleyOf(base, less))) chosen = less;
  }
  slack = 0;
  if ([0, 1].some((kind) => count(kind) > L.most[kind])) return null;
  for (const kind of [0, 1]) {
    if (count(kind)) continue;
    const extra = random.shuffle(cands.filter((c) => c.kind === kind && room(c)))[0];
    if (!extra) return null;
    chosen.push(extra);
  }
  // Spare clues bring a bare valley up to its fewest.
  while (chosen.length < L.clues[0]) {
    const extra = random.shuffle(cands.filter(room))[0];
    if (!extra) return null;
    chosen.push(extra);
  }
  if (chosen.length > L.clues[1]) return null;

  const v = valleyOf(base, chosen);
  v.bridges.sort((a, b) => a.at - b.at);
  v.mills.sort((a, b) => a.at - b.at);
  v.pairs.sort((a, b) => a[0] - b[0]);
  const r = search(v, 2, L.cap);
  if (r.cut || r.found !== 1 || r.list[0].join() !== truth) return null;

  // Without its cottages' marks, or on flat land, more than one river fits.
  if (search(v, 2, 3000, { loose: true }).found < 2) return null;
  if (level !== 'easy') {
    const flat = search({ ...v, heights: heights.map(() => 1) }, 2, 3000);
    if (flat.found < 2) return null;
  }
  if (L.fooled && finished(hasty(v))) return null;
  const n = lures(v, way);
  if (n < L.lures[0] || n > L.lures[1]) return null;
  return write(v);
}

await fill('mill-without-a-river', {
  make,
  same: (text) => {
    const v = read(text);
    return [write(v), write(mirror(v))].sort()[0];
  },
});
