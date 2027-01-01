// Obstacles grown on a grid of open ground: rounded patches and winding
// ridges with gaps, laid so that all open ground stays joined.
import { flood, type GridShape, type Random } from 'zolvery';

export interface Patch<K> {
  kind: K;
  /** `blob` grows a rounded patch, `ridge` a winding line with one gap. */
  shape: 'blob' | 'ridge';
  /** How many cells it covers, or how long the ridge runs. */
  size: number;
}

export interface ObstacleOptions<K> {
  patches: readonly Patch<K>[];
  /** Least open cells between two patches. Defaults to 1. */
  gap?: number;
  /** Whether patches keep off the outer ring of cells. */
  inside?: boolean;
  /** Fewest open neighbors an open cell may have, so no dead ends remain. Defaults to 2. */
  room?: number;
}

/** Whether every open cell joins the rest and has `room` open neighbors. */
export function joined(g: GridShape, open: (i: number) => boolean, room = 1): boolean {
  let first = -1;
  let count = 0;
  for (const i of g.cells) {
    if (!open(i)) continue;
    if (first < 0) first = i;
    count++;
    if (room > 1 && g.neighbors(i).filter(open).length < room) return false;
  }
  return first >= 0 && flood(g, first, open).length === count - 1;
}

function blob(
  g: GridShape,
  random: Random,
  at: number,
  size: number,
  free: (i: number) => boolean,
) {
  const cells = [at];
  const has = new Set(cells);
  while (cells.length < size) {
    const edge: number[] = [];
    // A cell beside two others is offered twice, which keeps patches round.
    for (const i of cells) for (const j of g.neighbors(i)) if (!has.has(j) && free(j)) edge.push(j);
    if (!edge.length) return null;
    const j = random.pick(edge);
    has.add(j);
    cells.push(j);
  }
  return cells;
}

function ridge(
  g: GridShape,
  random: Random,
  at: number,
  size: number,
  free: (i: number) => boolean,
) {
  const across = random.next() < 0.5;
  const along: [number, number] = across ? [0, 1] : [1, 0];
  const side: [number, number] = across ? [1, 0] : [0, 1];
  const line = [at];
  let i = at;
  while (line.length < size) {
    if (random.next() < 0.3) {
      const j = g.step(i, side, random.pick([-1, 1]));
      if (j >= 0 && free(j) && !line.includes(j)) {
        line.push(j);
        i = j;
        if (line.length >= size) break;
      }
    }
    i = g.step(i, along);
    if (i < 0 || !free(i)) return null;
    line.push(i);
  }
  const cut = random.int(1, size - 2);
  return line.filter((_, k) => k !== cut);
}

/**
 * Lays patches over a grid. Returns the kind covering each cell, or null for
 * open ground, and null altogether when a patch finds no place.
 */
export function obstacles<K>(
  g: GridShape,
  random: Random,
  { patches, gap = 1, inside = false, room = 2 }: ObstacleOptions<K>,
): (K | null)[] | null {
  const land = g.fill<K | null>(null);
  const taken: number[] = [];
  const free = (i: number) => {
    if (land[i] !== null) return false;
    const r = g.row(i);
    const c = g.col(i);
    if (inside && (r === 0 || c === 0 || r === g.rows - 1 || c === g.cols - 1)) return false;
    return taken.every((j) => g.distance(i, j) > gap);
  };
  for (const p of patches) {
    let placed = false;
    for (let t = 0; t < 30 && !placed; t++) {
      const at = random.int(0, g.size - 1);
      if (!free(at)) continue;
      const cells = (p.shape === 'blob' ? blob : ridge)(g, random, at, p.size, free);
      if (!cells) continue;
      for (const i of cells) land[i] = p.kind;
      if (joined(g, (i) => land[i] === null, room)) {
        taken.push(...cells);
        placed = true;
      } else for (const i of cells) land[i] = null;
    }
    if (!placed) return null;
  }
  return land;
}
