// Generates a small hillside of whole-number heights, falling from the top
// edge to the bottom, with gullies cut into it.
import { type GridShape, grid, type Random } from 'zolvery';

export interface HillsideOptions {
  rows: number;
  cols: number;
  low?: number;
  high?: number;
  /** Side gullies branching off the main one. */
  gullies?: number;
  /** Chance that a side gully starts above the one it leaves, so it stays dry. */
  sills?: number;
}

export interface Hillside {
  heights: number[];
  /** The cell on the top edge where the main gully starts. */
  source: number;
  /** Cells of every gully, the source first. */
  gullies: number[];
}

/** Smooth noise in [0, 1] over a grid. */
function noise(g: GridShape, random: Random, passes: number): number[] {
  let v = g.cells.map(() => random.next());
  for (let p = 0; p < passes; p++) {
    const was = v;
    v = was.map((x, i) => {
      const near = g.neighbors(i);
      return (x * 2 + near.reduce((a, j) => a + was[j], 0)) / (2 + near.length);
    });
  }
  const lo = Math.min(...v);
  const span = Math.max(...v) - lo || 1;
  return v.map((x) => (x - lo) / span);
}

export function hillside(random: Random, o: HillsideOptions): Hillside {
  const { rows, cols, low = 1, high = 5, gullies = 4, sills = 0.5 } = o;
  const g = grid(rows, cols);
  const span = high - low;
  const clamp = (v: number) => Math.max(low, Math.min(high, v));
  const rough = noise(g, random, 1);
  const lean = (random.next() - 0.5) * 0.5;
  const heights = g.cells.map((i) => {
    const down = g.row(i) / Math.max(1, rows - 1);
    const across = g.col(i) / Math.max(1, cols - 1) - 0.5;
    const t = 0.95 - down * 0.6 + lean * across + (rough[i] - 0.5) * 0.5;
    return clamp(Math.round(low + t * span));
  });

  const source = g.at(0, random.int(1, Math.max(1, cols - 2)));
  const cut = new Set([source]);
  heights[source] = random.next() < 0.8 ? high - 1 : high;

  const carve = (from: number, level: number, length: number): number[] => {
    const path: number[] = [];
    let i = from;
    for (let k = 0; k < length; k++) {
      const ways: number[] = [];
      for (const j of g.neighbors(i)) {
        if (cut.has(j) || g.row(j) < g.row(i)) continue;
        // Keeps gullies apart so each has banks.
        if (g.neighbors(j).filter((n) => cut.has(n)).length > 1) continue;
        ways.push(j);
        if (g.row(j) > g.row(i)) ways.push(j);
      }
      if (!ways.length) break;
      i = random.pick(ways);
      if (random.next() < 0.4) level = clamp(level - 1);
      cut.add(i);
      heights[i] = level;
      path.push(i);
    }
    return path;
  };

  carve(source, heights[source], random.int(rows, rows + cols - 1));
  let made = 0;
  for (let k = 0; k < gullies * 6 && made < gullies; k++) {
    const from = random.pick([...cut]);
    const ways = g.neighbors(from).filter((j) => !cut.has(j) && g.row(j) >= g.row(from));
    if (!ways.length) continue;
    const j = random.pick(ways);
    const sill = random.next() < sills;
    const level = clamp(heights[from] + (sill ? 1 : random.int(-1, 0)));
    made++;
    cut.add(j);
    heights[j] = level;
    carve(j, sill ? clamp(level - random.int(0, 1)) : level, random.int(2, 5));
  }

  // Banks stand above the gullies beside them.
  for (const i of g.cells) {
    if (cut.has(i)) continue;
    for (const j of g.neighbors(i)) {
      if (cut.has(j) && heights[i] <= heights[j]) {
        heights[i] = clamp(heights[j] + (random.next() < 0.15 ? 2 : 1));
      }
    }
  }
  return { heights, source, gullies: [...cut] };
}
