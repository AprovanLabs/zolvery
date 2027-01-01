import { mazeGrid } from '../play/maze';

/** An SVG path along the walls of a board, one unit per cell. */
export function wallPath(
  rows: number,
  cols: number,
  on: (edge: number) => boolean,
  flip = false,
): string {
  const x = (c: number) => (flip ? cols - c : c);
  const y = (r: number) => (flip ? rows - r : r);
  let d = '';
  // Walls that run on in one line draw as a single stroke.
  for (let r = 0; r <= rows; r++)
    for (let c = 0; c < cols; c++) {
      if (!on(r * cols + c)) continue;
      const from = c;
      while (c + 1 < cols && on(r * cols + c + 1)) c++;
      d += `M${x(from)} ${y(r)}H${x(c + 1)}`;
    }
  const flats = (rows + 1) * cols;
  for (let c = 0; c <= cols; c++)
    for (let r = 0; r < rows; r++) {
      const at = (k: number) => flats + k * (cols + 1) + c;
      if (!on(at(r))) continue;
      const from = r;
      while (r + 1 < rows && on(at(r + 1))) r++;
      d += `M${x(c)} ${y(from)}V${y(r + 1)}`;
    }
  return d;
}

function oneWall(rows: number, cols: number, e: number, flip: boolean): string {
  const g = mazeGrid(rows, cols);
  const [r, c] = g.edgeAt(e);
  const x = (v: number) => (flip ? cols - v : v);
  const y = (v: number) => (flip ? rows - v : v);
  return `M${x(c)} ${y(r)}${g.flat(e) ? `H${x(c + 1)}` : `V${y(r + 1)}`}`;
}

/** Walls between the cells of a `Grid`, drawn over them. */
export function WallLayer({
  rows,
  cols,
  walls,
  marked,
  flip = false,
  shown = () => true,
}: {
  rows: number;
  cols: number;
  walls: readonly number[];
  marked?: readonly number[];
  flip?: boolean;
  /** Whether a cell is on the board. Walls between hidden cells are left out. */
  shown?: (cell: number) => boolean;
}) {
  const g = mazeGrid(rows, cols);
  const lit = new Set((marked ?? []).filter((e) => g.isEdge(e)));
  const on = (e: number) => !!walls[e] && !lit.has(e) && g.beside(e).some(shown);
  return (
    <svg
      className="z-walls"
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={wallPath(rows, cols, on, flip)} />
      {[...lit].map((e) => (
        <path key={e} data-marked d={oneWall(rows, cols, e, flip)} pathLength={1} />
      ))}
    </svg>
  );
}
