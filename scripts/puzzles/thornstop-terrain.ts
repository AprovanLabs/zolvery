// Grows strips of blocked ground across a grid, such as ponds, hedges, or
// ridges. Strips keep apart from each other, so the open ground stays in
// one piece with narrow gaps between them.
import type { Dir, GridShape, Random } from 'zolvery';
import { ALL_DIRS, flood, ORTHO } from 'zolvery';

export interface StripOptions {
  /** How many strips to grow. */
  count: number;
  /** Fewest and most cells in a strip. */
  length: readonly [number, number];
  /** Chance that a strip starts at an edge of the board. Defaults to 0.5. */
  edge?: number;
  /** Chance that a strip carries straight on. Defaults to 0.6. */
  straight?: number;
}

/**
 * Cells covered by winding strips one cell wide. No strip touches another,
 * even at a corner, and no open cell is shut off. Returns fewer strips when
 * no more fit.
 */
export function strips(g: GridShape, random: Random, o: StripOptions): number[][] {
  const owner = g.fill(-1);
  const out: number[][] = [];
  const onEdge = (i: number) =>
    g.row(i) === 0 || g.col(i) === 0 || g.row(i) === g.rows - 1 || g.col(i) === g.cols - 1;
  const free = (i: number, mine: number, tail: readonly number[]) =>
    i >= 0 &&
    owner[i] < 0 &&
    g.neighbors(i, ALL_DIRS).every((j) => owner[j] < 0 || (owner[j] === mine && tail.includes(j)));
  const joined = () => {
    const land = g.cells.filter((i) => owner[i] < 0);
    return flood(g, land[0], (i) => owner[i] < 0).length === land.length - 1;
  };

  for (let k = 0; k < o.count; k++) {
    const want = random.int(o.length[0], o.length[1]);
    const rim = random.next() < (o.edge ?? 0.5);
    const starts = g.cells.filter((i) => onEdge(i) === rim && free(i, k, []));
    for (const start of random.shuffle(starts).slice(0, 6)) {
      const strip = [start];
      owner[start] = k;
      // Head inward from an edge.
      let dir: Dir = rim ? ORTHO.find((d) => g.step(start, d, -1) < 0)! : random.pick(ORTHO);
      while (strip.length < want) {
        const at = strip[strip.length - 1];
        const tail = strip.slice(-2);
        const sides = random.shuffle<Dir>([
          [dir[1], dir[0]],
          [-dir[1], -dir[0]],
        ]);
        const order = random.next() < (o.straight ?? 0.6) ? [dir, ...sides] : [...sides, dir];
        let moved = false;
        for (const d of order) {
          const j = g.step(at, d);
          if (!free(j, k, tail)) continue;
          // A strip may end at an edge but never runs along one.
          if (onEdge(j) && (onEdge(at) || strip.length < o.length[0] - 1)) continue;
          owner[j] = k;
          if (!joined()) {
            owner[j] = -1;
            continue;
          }
          strip.push(j);
          if (onEdge(j)) break;
          dir = d;
          moved = true;
          break;
        }
        if (!moved) break;
      }
      if (strip.length >= o.length[0]) {
        out.push(strip);
        break;
      }
      for (const i of strip) owner[i] = -1;
    }
  }
  return out;
}
