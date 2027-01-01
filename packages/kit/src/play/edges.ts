// Boards played on the lines between cells, as in Dots and Boxes, mazes, and loop puzzles.
import { type Dir, type GridShape, grid, ORTHO } from './grid';

/**
 * A `grid` whose cells have numbered sides. Every side between or around cells
 * is an edge, numbered from 0: first those running across, row by row, then
 * those running down. Lists of drawn edges hold one value per edge, and any
 * truthy value counts as drawn.
 */
export interface EdgeGrid extends GridShape {
  /** How many edges there are. */
  readonly edgeCount: number;
  /** Every edge in order. */
  readonly edges: readonly number[];
  /** Checks a value from a player. */
  isEdge(value: unknown): value is number;
  /** A new list with one value per edge. */
  fillEdges<T>(value: T | ((edge: number) => T)): T[];
  /** The four edges around a cell: top, right, bottom, left. */
  sides(cell: number): readonly number[];
  /** The edge on one side of a cell. */
  side(cell: number, dir: Dir): number;
  /** The edge between two neighboring cells, or -1. */
  between(a: number, b: number): number;
  /** The one or two cells an edge borders. */
  beside(edge: number): readonly number[];
  /** The cell across `edge` from `cell`, or -1 at the rim. */
  across(edge: number, cell: number): number;
  /** True for an edge that runs across, false for one that runs down. */
  flat(edge: number): boolean;
  /** Where an edge starts, in cells from the top left. It runs one cell right or down. */
  edgeAt(edge: number): readonly [row: number, col: number];
  /** True for an edge on the rim of the board. */
  rim(edge: number): boolean;
  /** How many sides of a cell are drawn. */
  drawn(values: ArrayLike<unknown>, cell: number): number;
  /** The cells that drawing `edge` would close in. */
  closes(values: ArrayLike<unknown>, edge: number): number[];
  /** Neighbors of a cell that no drawn edge walls off. */
  open(values: ArrayLike<unknown>, cell: number): number[];
  /** Groups of cells joined across undrawn edges, such as the rooms of a maze. */
  groups(values: ArrayLike<unknown>, keep?: (cell: number) => boolean): number[][];
  /** A name such as `a5 top` or `a1 bottom`. */
  edgeName(edge: number): string;
}

/**
 * Geometry for a board played on the lines between cells. `rows` and `cols`
 * count cells. It has every helper of `grid`, and `<EdgeBoard grid={g}>` draws
 * it. Create it once at the top of a file.
 */
export function edgeGrid(rows: number, cols: number = rows): EdgeGrid {
  const g = grid(rows, cols);
  const flats = (rows + 1) * cols;
  const edgeCount = flats + rows * (cols + 1);
  const edges: number[] = [];
  for (let e = 0; e < edgeCount; e++) edges.push(e);
  const flatAt = (r: number, c: number) => r * cols + c;
  const downAt = (r: number, c: number) => flats + r * (cols + 1) + c;
  const sides = g.cells.map((i) => {
    const r = g.row(i);
    const c = g.col(i);
    return [flatAt(r, c), downAt(r, c + 1), flatAt(r + 1, c), downAt(r, c)];
  });
  const near = g.cells.map((i) => ORTHO.map((d) => g.step(i, d)));
  const where = edges.map((e): [number, number] =>
    e < flats
      ? [Math.floor(e / cols), e % cols]
      : [Math.floor((e - flats) / (cols + 1)), (e - flats) % (cols + 1)],
  );
  const beside = edges.map((e) => {
    const [r, c] = where[e];
    const pair = e < flats ? [g.at(r - 1, c), g.at(r, c)] : [g.at(r, c - 1), g.at(r, c)];
    return pair.filter((i) => i >= 0);
  });
  const way = (d: Dir) => (d[0] < 0 ? 0 : d[1] > 0 ? 1 : d[0] > 0 ? 2 : d[1] < 0 ? 3 : -1);
  const drawn = (v: ArrayLike<unknown>, i: number) => {
    const s = sides[i];
    return (v[s[0]] ? 1 : 0) + (v[s[1]] ? 1 : 0) + (v[s[2]] ? 1 : 0) + (v[s[3]] ? 1 : 0);
  };
  const open = (v: ArrayLike<unknown>, i: number) => {
    const out: number[] = [];
    for (let d = 0; d < 4; d++) if (near[i][d] >= 0 && !v[sides[i][d]]) out.push(near[i][d]);
    return out;
  };

  return {
    ...g,
    edgeCount,
    edges,
    isEdge: (v): v is number =>
      typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < edgeCount,
    fillEdges: (v) =>
      edges.map((e) => (typeof v === 'function' ? (v as (e: number) => any)(e) : v)),
    sides: (i) => sides[i],
    side: (i, d) => sides[i][way(d)] ?? -1,
    between: (a, b) => {
      const d = b < 0 ? -1 : near[a].indexOf(b);
      return d < 0 ? -1 : sides[a][d];
    },
    beside: (e) => beside[e],
    across: (e, i) => (beside[e][0] === i ? (beside[e][1] ?? -1) : beside[e][0]),
    flat: (e) => e < flats,
    edgeAt: (e) => where[e],
    rim: (e) => beside[e].length === 1,
    drawn,
    closes: (v, e) => (v[e] ? [] : beside[e].filter((i) => drawn(v, i) === 3)),
    open,
    groups(v, keep) {
      const seen = g.cells.map((i) => (keep ? !keep(i) : false));
      const out: number[][] = [];
      for (const i of g.cells) {
        if (seen[i]) continue;
        seen[i] = true;
        const group = [i];
        for (let k = 0; k < group.length; k++)
          for (let d = 0; d < 4; d++) {
            const j = near[group[k]][d];
            if (j < 0 || seen[j] || v[sides[group[k]][d]]) continue;
            seen[j] = true;
            group.push(j);
          }
        out.push(group);
      }
      return out;
    },
    edgeName(e) {
      const [r, c] = where[e];
      if (e < flats)
        return r < rows ? `${g.name(g.at(r, c))} top` : `${g.name(g.at(r - 1, c))} bottom`;
      return c < cols ? `${g.name(g.at(r, c))} left` : `${g.name(g.at(r, c - 1))} right`;
    },
  };
}

/** The cheapest way between two points of an `EdgeNet`. */
export interface NetPath {
  cost: number;
  /** The edges along the way, in order. */
  edges: number[];
}

/** What each edge costs: a function, or one number per edge. `Infinity` closes an edge. */
export type EdgeCost = ((edge: number) => number) | ArrayLike<number>;

/**
 * Points placed anywhere, joined by numbered edges, as towns joined by roads.
 * Works with `flood` and draws with `<EdgeBoard grid={net}>`.
 */
export interface EdgeNet {
  /** How many points there are. */
  readonly size: number;
  /** Every point in order. */
  readonly cells: readonly number[];
  /** Where each point sits, in units where neighbors are about 1 apart. */
  readonly at: readonly (readonly [x: number, y: number])[];
  readonly edgeCount: number;
  readonly edges: readonly number[];
  isCell(value: unknown): value is number;
  isEdge(value: unknown): value is number;
  fillEdges<T>(value: T | ((edge: number) => T)): T[];
  /** The two points an edge joins. */
  beside(edge: number): readonly [number, number];
  /** The point across `edge` from `point`. */
  across(edge: number, point: number): number;
  /** The edge between two points, or -1. */
  between(a: number, b: number): number;
  /** The edges that touch a point. */
  around(point: number): readonly number[];
  neighbors(point: number): number[];
  /** The cost of reaching every point from `from`. */
  distances(from: number, cost?: EdgeCost): number[];
  /** The cheapest way from `from` to `to`, or null when there is none. */
  path(from: number, to: number, cost?: EdgeCost): NetPath | null;
  /** Groups of points joined by edges that `open` accepts. */
  groups(open: (edge: number) => boolean): number[][];
}

/**
 * A network of points and the edges between them, for maps of towns and
 * roads or any graph played on its lines. `<EdgeBoard grid={net}>` draws it,
 * with `cell` describing each point.
 */
export function edgeNet(
  at: readonly (readonly [number, number])[],
  links: readonly (readonly [number, number])[],
): EdgeNet {
  const size = at.length;
  const cells = at.map((_, i) => i);
  const edges = links.map((_, e) => e);
  const around: number[][] = cells.map(() => []);
  links.forEach(([a, b], e) => {
    around[a].push(e);
    around[b].push(e);
  });
  const across = (e: number, i: number) => (links[e][0] === i ? links[e][1] : links[e][0]);
  const index = (v: unknown, n: number): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < n;

  // Flat neighbors keep searches quick.
  const first = new Int32Array(size + 1);
  const next = new Int32Array(links.length * 2);
  const by = new Int32Array(links.length * 2);
  let k = 0;
  for (const i of cells) {
    first[i] = k;
    for (const e of around[i]) {
      next[k] = across(e, i);
      by[k++] = e;
    }
  }
  first[size] = k;

  const spread = (
    from: number,
    cost: EdgeCost | undefined,
    stop: number,
    via: Int32Array | null,
  ) => {
    const d = new Float64Array(size).fill(Infinity);
    const done = new Uint8Array(size);
    const w =
      typeof cost === 'function' ? Float64Array.from(edges, (e) => cost(e)) : (cost ?? null);
    d[from] = 0;
    for (;;) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < size; i++)
        if (!done[i] && d[i] < best) {
          best = d[i];
          u = i;
        }
      if (u < 0 || u === stop) return d;
      done[u] = 1;
      for (let j = first[u]; j < first[u + 1]; j++) {
        const v = next[j];
        const c = w ? best + w[by[j]] : best + 1;
        if (c < d[v]) {
          d[v] = c;
          if (via) via[v] = by[j];
        }
      }
    }
  };

  return {
    size,
    cells,
    at,
    edgeCount: links.length,
    edges,
    isCell: (v): v is number => index(v, size),
    isEdge: (v): v is number => index(v, links.length),
    fillEdges: (v) =>
      edges.map((e) => (typeof v === 'function' ? (v as (e: number) => any)(e) : v)),
    beside: (e) => links[e],
    across,
    between: (a, b) => around[a]?.find((e) => across(e, a) === b) ?? -1,
    around: (i) => around[i],
    neighbors: (i) => around[i].map((e) => across(e, i)),
    distances: (from, cost) => Array.from(spread(from, cost, -1, null)),
    path(from, to, cost) {
      const via = new Int32Array(size);
      const d = spread(from, cost, to, via);
      if (d[to] === Infinity) return null;
      const way: number[] = [];
      for (let i = to; i !== from; i = across(via[i], i)) way.push(via[i]);
      return { cost: d[to], edges: way.reverse() };
    },
    groups(open) {
      const seen = new Uint8Array(size);
      const out: number[][] = [];
      for (const i of cells) {
        if (seen[i]) continue;
        seen[i] = 1;
        const group = [i];
        for (let k = 0; k < group.length; k++)
          for (const e of around[group[k]]) {
            const j = across(e, group[k]);
            if (seen[j] || !open(e)) continue;
            seen[j] = 1;
            group.push(j);
          }
        out.push(group);
      }
      return out;
    },
  };
}
