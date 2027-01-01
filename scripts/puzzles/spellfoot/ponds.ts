// Ponds for a small valley that is crossed from bottom to top. Inlets from
// alternate sides bend the way up, which the kit's `terrain` doesn't shape.
import { type GridShape, generate, landmasses, type Random, routes, scatter } from 'zolvery';

export interface PondPlan {
  /** Long ponds that reach in from a side and leave a way round. */
  inlets: number;
  /** Length of each inlet in squares. */
  reach: readonly [number, number];
  /** Small ponds out in the open. */
  pools: number;
  /** Squares in each pool. */
  size: readonly [number, number];
}

export interface Ponds {
  /** True for each square of water. */
  water: boolean[];
  /** Steps from each square to the top row, around the water. */
  climb: readonly number[];
}

function lay(g: GridShape, plan: PondPlan, random: Random): boolean[] {
  const water = g.fill(() => false);
  const dry = (i: number) => i >= 0 && !water[i];
  // Inlets alternate sides, spread down the middle rows.
  let left = random.next() < 0.5;
  const span = g.rows - 3;
  for (let k = 0; k < plan.inlets; k++) {
    const lo = 1 + Math.floor((k * span) / plan.inlets);
    const hi = Math.max(lo, Math.floor(((k + 1) * span) / plan.inlets));
    let row = random.int(lo, hi);
    const len = random.int(plan.reach[0], plan.reach[1]);
    for (let n = 0; n < len; n++) {
      const col = left ? n : g.cols - 1 - n;
      water[g.at(row, col)] = true;
      // Now and then the shore bends.
      if (n > 0 && n < len - 1 && random.next() < 0.2) {
        const to = row + (random.next() < 0.5 ? -1 : 1);
        if (to >= 1 && to <= g.rows - 2) {
          row = to;
          water[g.at(row, col)] = true;
        }
      }
    }
    left = !left;
  }
  const wet = g.cells.filter((i) => water[i]);
  const seeds = scatter(random, plan.pools, {
    from: g.cells,
    gap: 3,
    apart: g.distance,
    taken: wet,
    fits: (i) => g.row(i) >= 1 && g.row(i) <= g.rows - 2,
  });
  for (const seed of seeds) {
    const pool = [seed];
    water[seed] = true;
    const size = random.int(plan.size[0], plan.size[1]);
    for (let t = 0; t < 12 && pool.length < size; t++) {
      const j = random.pick(g.neighbors(random.pick(pool)));
      if (!dry(j) || g.row(j) < 1 || g.row(j) > g.rows - 2) continue;
      if (g.neighbors(j).some((n) => water[n] && !pool.includes(n))) continue;
      water[j] = true;
      pool.push(j);
    }
  }
  return water;
}

/** Whether all dry land joins up and no square is boxed in. */
function open(g: GridShape, water: boolean[]): boolean {
  const land = landmasses(g, (i) => !water[i]);
  if (land.length !== 1) return false;
  return land[0].every((i) => g.neighbors(i).filter((j) => !water[j]).length >= 2);
}

/** Lays out ponds that leave every dry square reachable. */
export function ponds(g: GridShape, plan: PondPlan, random: Random): Ponds {
  const water = generate(random, {
    make: (r) => lay(g, plan, r),
    playable: (w) => open(g, w),
    tries: 30,
    fallback: () => g.fill(() => false),
  });
  const top = g.cells.slice(0, g.cols).filter((i) => !water[i]);
  return { water, climb: routes(g, top, { open: (i) => !water[i] }).steps };
}
