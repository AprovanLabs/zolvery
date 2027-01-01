// Terraced land that falls toward a sea along its bottom edge, and rivers
// that wind down it. Knows nothing of what is built around them.
import {
  DIAGONAL,
  edgeNet,
  flood,
  type GridShape,
  generate,
  type Random,
  routes,
  scatter,
} from 'zolvery';

export interface LandOptions {
  /** How many terraces, counting the shore. */
  levels: number;
  /** How far each terrace edge may stray from its usual row. */
  stray?: number;
  /** Spurs pushed down into lower land and inlets pushed up into higher. */
  spurs?: number;
}

/**
 * Heights from `levels` at the top down to 1 at the shore. Every square can
 * drain to the bottom row without climbing.
 */
export function terraces(g: GridShape, random: Random, o: LandOptions): number[] {
  const { levels, stray = 2, spurs = 2 } = o;
  const h = g.fill(1);
  // Each edge is the first row below a terrace, column by column.
  let above = new Array<number>(g.cols).fill(0);
  for (let k = 1; k < levels; k++) {
    const mid = (k * g.rows) / levels;
    const lo = Math.max(k, Math.round(mid) - stray);
    const hi = Math.min(g.rows - (levels - k), Math.round(mid) + stray);
    const tilt = (random.next() - 0.5) * 3;
    let drift = random.int(-1, 1);
    const edge: number[] = [];
    for (let c = 0; c < g.cols; c++) {
      if (c && random.next() < 0.45) drift += random.pick([-1, 1]);
      drift = Math.max(-stray, Math.min(stray, drift));
      let y = Math.round(mid + drift + tilt * (c / (g.cols - 1) - 0.5));
      y = Math.max(lo, Math.min(hi, y));
      if (c) y = Math.max(edge[c - 1] - 1, Math.min(edge[c - 1] + 1, y));
      edge.push(Math.max(y, above[c] + 1));
    }
    for (let c = 0; c < g.cols; c++) for (let r = 0; r < edge[c]; r++) h[g.at(r, c)]++;
    above = edge;
  }
  const rim = g.cells.filter((i) => g.neighbors(i).some((j) => h[j] !== h[i]));
  for (const i of scatter(random, spurs, { from: rim, gap: 3, apart: g.distance })) {
    const others = g.neighbors(i).filter((j) => Math.abs(h[j] - h[i]) === 1);
    if (!others.length) continue;
    const from = random.pick(others);
    const was = h[i];
    const dir: [number, number] = [g.row(i) - g.row(from), g.col(i) - g.col(from)];
    // A tongue of land, one or two squares long and sometimes two wide.
    const long = random.int(1, 2);
    const wide = random.next() < 0.5;
    for (let k = 0; k < long; k++) {
      const j = g.step(i, dir, k);
      if (j < 0 || h[j] !== was) break;
      h[j] = h[from];
      const w = g.step(j, [dir[1], dir[0]]);
      if (wide && w >= 0 && h[w] === was) h[w] = h[from];
    }
  }
  tidy(g, h);
  drain(g, h);
  tidy(g, h);
  drain(g, h);
  return h;
}

/** Folds lone squares and pinched corners into the land around them. */
function tidy(g: GridShape, h: number[]) {
  for (let pass = 0; pass < 4; pass++) {
    for (const i of g.cells) {
      const near = g.neighbors(i);
      if (!near.some((j) => h[j] === h[i])) h[i] = h[near[0]];
      // No cliffs two terraces tall.
      for (const j of near) if (h[i] - h[j] > 1) h[i] = h[j] + 1;
      const [a, b, c] = [g.step(i, [0, 1]), g.step(i, [1, 0]), g.step(i, DIAGONAL[1])];
      if (c >= 0 && h[i] === h[c] && h[a] !== h[i] && h[b] !== h[i]) h[a] = h[i];
    }
  }
}

/** Lowers the lip of any hollow that holds water, until all land drains to the bottom row. */
export function drain(g: GridShape, h: number[]) {
  const shore = g.cells.slice(g.size - g.cols);
  const up = { size: g.size, neighbors: (i: number) => g.neighbors(i).filter((j) => h[j] >= h[i]) };
  for (;;) {
    const { steps } = routes(up, shore);
    let lip = -1;
    let low = Infinity;
    for (const i of g.cells) {
      if (steps[i] >= 0) continue;
      for (const j of g.neighbors(i)) {
        if (steps[j] < 0) continue;
        if (lip < 0 || h[j] - h[i] < h[lip] - low) {
          lip = j;
          low = h[i];
        }
      }
    }
    if (lip < 0) return;
    h[lip] = low;
  }
}

export interface RiverOptions {
  /** Fewest and most squares of land the river covers. */
  length: readonly [number, number];
  /** Fewest bends. */
  bends: number;
  /** How many rivers to weigh against each other. */
  tries?: number;
}

export function bendsOf(path: readonly number[]): number {
  let n = 0;
  for (let k = 2; k < path.length; k++)
    if (path[k] - path[k - 1] !== path[k - 1] - path[k - 2]) n++;
  return n;
}

/**
 * A winding river from the top row to the bottom row that never climbs and
 * never runs beside itself. Returns its squares, or null when none fits.
 */
export function windingRiver(
  g: GridShape,
  h: readonly number[],
  random: Random,
  o: RiverOptions,
): number[] | null {
  const near = g.cells.map((i) => g.neighbors(i));
  const shore = g.size - g.cols;
  const links: [number, number][] = [];
  for (const i of g.cells) for (const j of near[i]) if (j > i) links.push([i, j]);
  const net = edgeNet(
    g.cells.map((i) => [g.col(i), g.row(i)] as const),
    links,
  );
  const [least, most] = o.length;
  const one = (): number[] | null => {
    // Each river has its own leanings across the land.
    const lean = g.fill(() => 1 + random.next() * 6);
    const start = random.int(0, g.cols - 1);
    const far = net.distances(shore + random.int(0, g.cols - 1), (e) => {
      const [a, b] = net.beside(e);
      return (lean[a] + lean[b]) / 2;
    });
    const path = [start];
    const wet = new Set(path);
    let work = 250;
    const go = (): boolean => {
      const at = path[path.length - 1];
      if (at >= shore && path.length >= least && bendsOf(path) >= o.bends) {
        if (path.length >= most || random.next() < 0.75) return true;
      }
      if (path.length >= most || --work < 0) return false;
      const was = path.length > 1 ? at - path[path.length - 2] : g.cols;
      const next = near[at]
        .filter((j) => !wet.has(j) && h[j] <= h[at] && !near[j].some((q) => q !== at && wet.has(q)))
        .map((j) => ({
          j,
          k: far[j] * 0.3 + random.next() * 5 - (j - at === was ? 1 : 0),
        }))
        .sort((a, b) => a.k - b.k);
      for (const { j } of next) {
        path.push(j);
        wet.add(j);
        if (go()) return true;
        path.pop();
        wet.delete(j);
      }
      return false;
    };
    return go() ? path : null;
  };
  return generate<number[] | null>(random, {
    tries: o.tries ?? 6,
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

/**
 * Which bank each square is on for a river from the top row to the bottom
 * row: 0 for the river, 1 for the bank on the left of the map, 2 for the right.
 */
export function banks(g: GridShape, path: readonly number[]): number[] {
  const side = g.fill(0);
  const wet = new Set(path);
  const mark = (i: number, s: number) => {
    if (i < 0 || wet.has(i) || side[i]) return;
    side[i] = s;
    for (const j of flood(g, i, (q) => !wet.has(q))) side[j] = s;
  };
  // The way in from above and out below, as [rows, columns].
  const way = (k: number): [number, number] => {
    if (k <= 0 || k >= path.length) return [1, 0];
    return [g.row(path[k]) - g.row(path[k - 1]), g.col(path[k]) - g.col(path[k - 1])];
  };
  path.forEach((i, k) => {
    for (const [dr, dc] of [way(k), way(k + 1)]) {
      mark(g.step(i, [dc, -dr]), 1);
      mark(g.step(i, [-dc, dr]), 2);
    }
  });
  return side;
}
