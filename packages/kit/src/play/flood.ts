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
