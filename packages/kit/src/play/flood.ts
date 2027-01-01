// Spreading across connected cells of a `grid`, `hexGrid`, or `lineBoard`.

/** What `flood` needs of a board. */
export interface FloodBoard {
  readonly size: number;
  neighbors(cell: number): number[];
}

/**
 * The cells reached from `from` by stepping onto neighbors that `open`
 * accepts, nearest first. `from` itself is left out, so this finds both the
 * cells joined to one cell and the cells a whole area spreads into.
 */
export function flood(
  board: FloodBoard,
  from: number | readonly number[],
  open: (cell: number) => boolean,
): number[] {
  const seen = new Uint8Array(board.size);
  const start = typeof from === 'number' ? [from] : from;
  for (const i of start) seen[i] = 1;
  const out: number[] = [];
  const spread = (i: number) => {
    for (const j of board.neighbors(i)) {
      if (seen[j]) continue;
      seen[j] = 1;
      if (open(j)) out.push(j);
    }
  };
  for (const i of start) spread(i);
  for (let k = 0; k < out.length; k++) spread(out[k]);
  return out;
}

/** How far every cell is from the nearest of some starting cells. */
export interface Routes {
  /** Steps from the nearest start to each cell, or -1 where no route leads. */
  readonly steps: readonly number[];
  /** Cells reached other than the starts, nearest first. */
  readonly reached: readonly number[];
  /** The neighbor one step nearer a start, or -1 at a start or where no route leads. */
  toward(cell: number): number;
  /** The neighbor one step farther from every start, or -1. */
  away(cell: number): number;
  /**
   * The cells walked from `cell` to the nearest start, both included, or null.
   * `cell` itself may be closed, as when a piece steps out of one.
   */
  path(cell: number): number[] | null;
}

/**
 * Measures the shortest routes over a board from one cell or several, around
 * cells that `open` refuses. Use it for how far a piece can walk (`most`),
 * and for pieces that head for the nearest goal: start at the goals and let
 * each piece step `toward` them. `prefer` orders equally good neighbors, so
 * ties can be broken the same way every time; lower goes first. A route may
 * end on a cell that `halt` accepts but not pass through it, as with rough
 * ground that stops a piece.
 */
export function routes(
  board: FloodBoard,
  from: number | readonly number[],
  {
    open,
    halt,
    most = Infinity,
    prefer,
  }: {
    open?: (cell: number) => boolean;
    /** Cells where a route may end but not pass through, such as rough ground. */
    halt?: (cell: number) => boolean;
    most?: number;
    prefer?: (from: number, to: number) => number;
  } = {},
): Routes {
  const steps: number[] = new Array(board.size).fill(-1);
  const queue: number[] = [];
  for (const i of typeof from === 'number' ? [from] : from) {
    if (steps[i] === 0) continue;
    steps[i] = 0;
    queue.push(i);
  }
  const starts = queue.length;
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    if (steps[i] >= most || (halt && k >= starts && halt(i))) continue;
    for (const j of board.neighbors(i)) {
      if (steps[j] >= 0 || (open && !open(j))) continue;
      steps[j] = steps[i] + 1;
      queue.push(j);
    }
  }
  const next = (i: number, by: number) => {
    if (steps[i] < 0 || steps[i] + by < 0) return -1;
    let best = -1;
    let low = Infinity;
    for (const j of board.neighbors(i)) {
      if (steps[j] !== steps[i] + by) continue;
      if (halt && (by < 0 ? steps[j] > 0 && halt(j) : steps[i] > 0 && halt(i))) continue;
      if (!prefer) return j;
      const p = prefer(i, j);
      if (p < low) [best, low] = [j, p];
    }
    return best;
  };
  return {
    steps,
    reached: queue.slice(starts),
    toward: (i) => next(i, -1),
    away: (i) => next(i, 1),
    path(i) {
      let j = i;
      if (!(steps[i] >= 0)) {
        j = -1;
        for (const k of board.neighbors(i))
          if (
            steps[k] >= 0 &&
            steps[k] < most &&
            !(halt && steps[k] > 0 && halt(k)) &&
            (j < 0 || steps[k] < steps[j])
          )
            j = k;
        if (j < 0) return null;
      }
      const out = j === i ? [i] : [i, j];
      for (j = next(j, -1); j >= 0; j = next(j, -1)) out.push(j);
      return out;
    },
  };
}
