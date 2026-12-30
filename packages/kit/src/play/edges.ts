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
