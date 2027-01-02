// Lays out a board for two sides that face each other: one home each and
// short ridges of blocked cells, the same for both after half a turn.
import {
  type GridShape,
  generate,
  makeLandforms,
  type Random,
  routes,
  type Symmetry,
  symmetry,
} from 'zolvery';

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

function lay(random: Random, g: GridShape, o: MeadowOptions, twin: Symmetry): Meadow | null {
  const home = random.pick(o.homes);
  const other = twin.twin(home);
  const made = makeLandforms(random, g, {
    ground: false,
    symmetry: 'half-turn',
    gap: 0,
    fits: (i) => g.distance(i, home) > 1 && g.distance(i, other) > 1,
    forms: [{ kind: true, shape: 'ridge', size: [1, o.ridge ?? 3], cover: o.rocks, wander: 0 }],
  });
  if (!made) return null;
  return { homes: [home, other], rocks: g.cells.filter((i) => made.tiles[i]) };
}

/** A board where every open cell can be reached and the way between homes bends. */
export function meadow(random: Random, g: GridShape, o: MeadowOptions): Meadow {
  const twin = symmetry(g);
  const { made } = generate<{ made: Meadow; worth: number }>(random, {
    tries: 12,
    make: (r) => {
      const made = lay(r, g, o, twin);
      if (!made) return null;
      const { homes, rocks } = made;
      const shut = new Set(rocks);
      const way = routes(g, homes[0], { open: (i) => !shut.has(i) });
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
        made: { homes: [home, twin.twin(home)], rocks: twin.both(rocks) },
        worth: 0,
      };
    },
  });
  return made;
}
