// Lays out a board for two sides that face each other: one home each and
// short ridges of blocked cells, the same for both after half a turn.
import { type GridShape, generate, ORTHO, type Random, routes, scatter } from 'zolvery';

export interface MeadowOptions {
  /** Blocked cells in each half. */
  rocks: number;
  /** Cells in the bottom half where the first home may stand. */
  homes: readonly number[];
  /** Longest ridge. Defaults to 3. */
  ridge?: number;
}

export interface Meadow {
  /** The home of each side, the bottom one first. */
  homes: [number, number];
  /** Blocked cells on the whole board. */
  rocks: number[];
}

const walk = (g: GridShape, a: number, b: number) =>
  Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));

/** The cell across the middle of the board. */
const across = (g: GridShape, cell: number) => g.size - 1 - cell;

function lay(random: Random, g: GridShape, o: MeadowOptions): Meadow | null {
  const home = random.pick(o.homes);
  const other = across(g, home);
  const half = g.cells.filter((i) => i >= g.size / 2);
  const fits = (i: number) =>
    i >= g.size / 2 && g.distance(i, home) > 1 && g.distance(i, other) > 1;
  const longest = o.ridge ?? 3;
  const taken = new Set<number>();
  const seeds = scatter(random, o.rocks, {
    from: half,
    gap: 2,
    apart: (a, b) => walk(g, a, b),
    fits,
  });
  for (const seed of seeds) {
    if (taken.size >= o.rocks) break;
    if (taken.has(seed)) continue;
    const length = Math.min(random.int(1, longest), o.rocks - taken.size);
    const dir = random.pick(ORTHO);
    taken.add(seed);
    for (let k = 1; k < length; k++) {
      const next = g.step(seed, dir, k);
      if (next < 0 || !fits(next) || taken.has(next)) break;
      taken.add(next);
    }
  }
  if (taken.size < o.rocks) return null;
  const rocks = [...taken].flatMap((i) => [i, across(g, i)]).sort((a, b) => a - b);
  return { homes: [home, other], rocks };
}

/** A board where every open cell can be reached and the way between homes bends. */
export function meadow(random: Random, g: GridShape, o: MeadowOptions): Meadow {
  const open = g.size - o.rocks * 2;
  const { made } = generate<{ made: Meadow; worth: number }>(random, {
    tries: 12,
    make: (r) => {
      const made = lay(r, g, o);
      if (!made) return null;
      const { homes, rocks } = made;
      const shut = new Set(rocks);
      const way = routes(g, homes[0], { open: (i) => !shut.has(i) });
      if (way.reached.length < open - 1) return null;
      // Ridges near the middle and a way around them make the ground matter.
      const detour = way.steps[homes[1]] - walk(g, homes[0], homes[1]);
      const inner = rocks.filter((i) => g.col(i) > 0 && g.col(i) < g.cols - 1).length;
      return { made, worth: Math.min(detour, 4) + inner / 2 };
    },
    score: (c) => c.worth,
    enough: 5,
    fallback: () => {
      const home = o.homes[0];
      const rocks = g.cells
        .filter((i) => i >= g.size / 2 && g.distance(i, home) > 1 && g.col(i) % 2 === 0)
        .slice(-o.rocks);
      return {
        made: { homes: [home, across(g, home)], rocks: rocks.flatMap((i) => [i, across(g, i)]) },
        worth: 0,
      };
    },
  });
  return made;
}
