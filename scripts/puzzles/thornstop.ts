// Generates gardens for Thornstop. A garden is kept when the brambles take
// many stones to stop, planning beats simpler players, and only a few first
// stones lead to the target.
import { generate, type Random, routes, type Strength, scatter, turnBoard } from 'zolvery';
import {
  BED,
  BEDS,
  BOARD,
  BRAMBLE,
  begin,
  COLS,
  type Garden,
  GRASS,
  g,
  POND,
  pave,
  ROWS,
  SEED,
  tally,
  write,
} from '../../games/thornstop/garden';
import { fill } from './bank';
import { type Line, likely, plan, simple } from './thornstop-solve';
import { strips } from './thornstop-terrain';

interface Level {
  /** After how many stones each seed sprouts. */
  waits: number[];
  /** Fewest stones laid while a flower bed is still at stake, and most in all. */
  stones: [number, number];
  /** How far the best line must lead the simpler players. */
  lead: [number, number];
  /** Lowest and highest target as a share of the best score. */
  share: [number, number];
  /** Width of the shallow search that sets the target. */
  shallow: number;
  /** Whether that search reaches the target. Otherwise the target lies just past it. */
  gentle: boolean;
  /** Fewest and most first stones that lead to the target. */
  openings: [number, number];
}

const LEVELS: Record<Strength, Level> = {
  easy: {
    waits: [5],
    stones: [7, 12],
    lead: [6, 45],
    share: [0.72, 0.8],
    shallow: 3,
    gentle: true,
    openings: [5, 99],
  },
  medium: {
    waits: [5, 10],
    stones: [10, 15],
    lead: [15, 999],
    share: [0.88, 0.94],
    shallow: 3,
    gentle: false,
    openings: [2, 6],
  },
  hard: {
    waits: [4, 8, 12],
    stones: [12, 18],
    lead: [20, 999],
    share: [0.92, 0.97],
    shallow: 6,
    gentle: false,
    openings: [2, 4],
  },
};

function lay(r: Random, L: Level): number[] | null {
  const count = r.int(3, 4);
  const ponds = strips(g, r, { count, length: [3, 5], edge: 0.6, straight: 0.55 });
  if (ponds.length < count) return null;
  const cells = g.fill(GRASS);
  for (const p of ponds) for (const i of p) cells[i] = POND;
  const land = g.cells.filter((i) => cells[i] === GRASS);
  const roomy = land.filter(
    (i) => BOARD.neighbors(i).filter((j) => cells[j] === GRASS).length >= 3,
  );
  const from = scatter(r, L.waits.length + 1, { from: roomy, gap: 4, apart: g.distance });
  if (from.length <= L.waits.length) return null;
  const pass = { open: (i: number) => cells[i] !== POND };
  const first = routes(BOARD, from[0], pass);
  const w = routes(BOARD, from, pass);
  const beds = scatter(r, BEDS, {
    from: land,
    gap: 2,
    apart: g.distance,
    fits: (i) => first.steps[i] >= 3 && w.steps[i] >= 2,
  });
  if (beds.length < BEDS) return null;
  for (const b of beds) cells[b] = BED;
  cells[from[0]] = BRAMBLE;
  L.waits.forEach((wait, k) => {
    cells[from[k + 1]] = SEED + wait - 1;
  });
  return cells;
}

/** How a line of play unfolds. */
function shape(now: Garden, line: Line) {
  let at = now;
  let busy = 0;
  let idle = 0;
  line.steps.forEach((i, k) => {
    if (at.reach.some((j) => at.cells[j] === BED && at.when[j] > 1)) busy = k + 1;
    if (!at.next.length) idle++;
    at = pave(at, i);
  });
  return { busy, idle };
}

/** Whether the right number of first stones lead to `goal`. */
function openings(now: Garden, best: Line, goal: number, L: Level) {
  const [few, many] = L.openings;
  let n = 1;
  for (const i of likely(now)) {
    if (i === best.steps[0]) continue;
    if (plan(pave(now, i), 10).score >= goal) n++;
    if (n > many) return false;
    if (L.gentle && n >= few) return true;
  }
  return n >= few;
}

/** The winning score, or 0 when none in range fits the level. */
function aim(best: number, rival: number, L: Level): number {
  const low = Math.round(best * L.share[0]);
  const high = Math.min(best - 1, Math.round(best * L.share[1]));
  if (L.gentle) return rival >= low ? Math.min(high, rival) : 0;
  const goal = Math.max(low, rival + 1);
  return goal <= high ? goal : 0;
}

function make(level: Strength, r: Random): string | null {
  const L = LEVELS[level];
  const cells = generate<number[] | null>(r, { make: (x) => lay(x, L), fallback: null });
  if (!cells) return null;
  const now = begin(cells);
  const rough = plan(now, 10);
  if (shape(now, rough).busy < L.stones[0] - 1) return null;
  const shallow = plan(now, L.shallow).score;
  if (!L.gentle && shallow > rough.score) return null;
  const wide = plan(now, 50);
  const best = wide.score >= rough.score ? wide : rough;
  const { busy, idle } = shape(now, best);
  if (busy < L.stones[0] || best.steps.length > L.stones[1]) return null;
  if (idle > 3) return null;
  const beds = tally(best.end.cells).beds;
  if (beds < 4 || beds > 7) return null;
  const plain = simple(now).score;
  const lead = best.score - plain;
  if (lead < L.lead[0] || lead > L.lead[1]) return null;
  const target = aim(best.score, L.gentle ? shallow : Math.max(shallow, plain), L);
  if (!target) return null;
  if (!openings(now, best, target, L)) return null;
  return write({ cells, target, best: best.steps });
}

await fill('thornstop', {
  make,
  same(p) {
    const map = [...p.split(' ')[0]];
    return [0, 1, 2, 3].map((w) => turnBoard(map, ROWS, COLS, w).join('')).sort()[0];
  },
});
