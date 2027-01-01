// Smooth height maps for a grid, with the same number of cells at every height.
import { ALL_DIRS, type GridShape, type Random, scatter } from 'zolvery';

export interface ReliefOptions {
  /** Heights run from 1 to `levels`. */
  levels: number;
  /** How many hills the land rises to. Defaults to 1. */
  peaks?: number;
  /** How ragged the slopes are, from 0 for clean rings to about 1. Defaults to 0.3. */
  rough?: number;
}

/**
 * One height per cell of `board`. Cells are ranked by a smooth field of hills
 * and dealt out evenly, so every height covers the same share of the board.
 */
export function relief(
  board: GridShape,
  random: Random,
  { levels, peaks = 1, rough = 0.3 }: ReliefOptions,
): number[] {
  const { rows, cols, cells } = board;
  const span = Math.max(rows, cols);
  const tops = scatter(random, peaks, {
    from: cells,
    gap: Math.max(1, Math.floor(span / 2)),
    apart: board.distance,
  });
  const hills = tops.map((i, k) => ({
    r: board.row(i) + random.next() - 0.5,
    c: board.col(i) + random.next() - 0.5,
    // Later hills stay a little lower, so one summit leads.
    lift: k ? 0.8 + random.next() * 0.15 : 1,
    // Stretched hills make ridges and bars.
    along: 0.8 + random.next() * 0.5,
  }));
  const tiltR = random.next() * 2 - 1;
  const tiltC = random.next() * 2 - 1;
  let noise = board.fill(() => random.next());
  for (let pass = 0; pass < 2; pass++) {
    const was = noise;
    noise = board.fill((i) => {
      const near = board.neighbors(i, ALL_DIRS);
      return (was[i] * 2 + near.reduce((s, j) => s + was[j], 0)) / (near.length + 2);
    });
  }
  const field = board.fill((i, r, c) => {
    let top = -Infinity;
    for (const h of hills) {
      const dr = (r - h.r) * h.along;
      const dc = (c - h.c) / h.along;
      top = Math.max(top, h.lift - Math.sqrt(dr * dr + dc * dc) / span);
    }
    const tilt = tiltR * (r / rows - 0.5) + tiltC * (c / cols - 0.5);
    return top + 0.25 * tilt + rough * 2 * (noise[i] - 0.5);
  });
  const order = cells.slice().sort((a, b) => field[a] - field[b] || a - b);
  const out = board.fill(0);
  order.forEach((i, k) => {
    out[i] = 1 + Math.floor((k * levels) / cells.length);
  });
  soften(board, out);
  return out;
}

/** Trades heights between neighbors wherever that eases the slopes around them. */
function soften(board: GridShape, h: number[]) {
  const near = board.cells.map((i) => board.neighbors(i));
  const strain = (i: number) => near[i].reduce((s, j) => s + (h[i] - h[j]) ** 2, 0);
  for (let pass = 0, moved = true; moved && pass < 20; pass++) {
    moved = false;
    for (const i of board.cells)
      for (const j of near[i]) {
        if (j < i || h[i] === h[j]) continue;
        const was = strain(i) + strain(j);
        [h[i], h[j]] = [h[j], h[i]];
        if (strain(i) + strain(j) < was) moved = true;
        else [h[i], h[j]] = [h[j], h[i]];
      }
  }
}

/** The largest step in height between two neighbors. */
export function steepest(board: GridShape, heights: readonly number[]): number {
  let most = 0;
  for (const i of board.cells)
    for (const j of board.neighbors(i)) most = Math.max(most, Math.abs(heights[i] - heights[j]));
  return most;
}
