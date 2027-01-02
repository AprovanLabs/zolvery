// Ponds for a small valley that is crossed from bottom to top. Inlets from
// alternate sides bend the way up.
import {
  type GridShape,
  generate,
  type Landform,
  makeLandforms,
  type Random,
  routes,
} from 'zolvery';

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

function lay(g: GridShape, plan: PondPlan, random: Random): boolean[] | null {
  // Inlets alternate sides, spread down the middle rows.
  const left = random.next() < 0.5;
  const span = g.rows - 3;
  const forms: Landform<boolean>[] = [];
  for (let k = 0; k < plan.inlets; k++) {
    const lo = 1 + Math.floor((k * span) / plan.inlets);
    const hi = Math.max(lo, Math.floor(((k + 1) * span) / plan.inlets));
    const col = (k % 2 === 0) === left ? 0 : g.cols - 1;
    const from: number[] = [];
    for (let r = lo; r <= hi; r++) from.push(g.at(r, col));
    forms.push({ kind: true, shape: 'ridge', size: plan.reach, lay: 'across', wander: 0.2, from });
  }
  forms.push({ kind: true, size: plan.size, count: plan.pools, optional: true });
  const made = makeLandforms(random, g, {
    forms,
    ground: false,
    room: 2,
    fits: (i) => g.row(i) >= 1 && g.row(i) <= g.rows - 2,
  });
  return made?.tiles ?? null;
}

/** Lays out ponds that leave every dry square reachable. */
export function ponds(g: GridShape, plan: PondPlan, random: Random): Ponds {
  const water = generate(random, {
    make: (r) => lay(g, plan, r),
    tries: 30,
    fallback: () => g.fill(() => false),
  });
  const top = g.cells.slice(0, g.cols).filter((i) => !water[i]);
  return { water, climb: routes(g, top, { open: (i) => !water[i] }).steps };
}
