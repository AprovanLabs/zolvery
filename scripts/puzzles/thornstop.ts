// Generates gardens for Thornstop. A garden is kept when planning beats
// walling in the nearest flower bed, the brambles take several stones to
// stop, and several first stones lead to a decent score.
import { generate, type Random, routes, type Strength, scatter, turnBoard } from 'zolvery';
import {
  BED,
  BEDS,
  BOARD,
  BRAMBLE,
  begin,
  COLS,
  choices,
  type Garden,
  GRASS,
  g,
  POND,
  pave,
  quick,
  ROWS,
  tally,
  write,
} from '../../games/thornstop/garden';
import { fill } from './bank';
import { type Line, plan, playOut, waller } from './thornstop-solve';
import { strips } from './thornstop-terrain';

interface Level {
  ponds: [number, number];
  length: [number, number];
  /** Fewest stones in the best line. */
  stones: number;
  /** How far the best line must lead the simpler players. */
  lead: [number, number];
  /** Share of the best score that counts as decent. */
  decent: number;
  /** First stones that must lead to a decent score. */
  openings: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: { ponds: [2, 3], length: [3, 5], stones: 4, lead: [6, 22], decent: 0.7, openings: 6 },
  medium: { ponds: [2, 3], length: [3, 5], stones: 5, lead: [12, 99], decent: 0.75, openings: 4 },
  hard: { ponds: [2, 3], length: [3, 4], stones: 6, lead: [16, 99], decent: 0.8, openings: 3 },
};

function lay(r: Random, L: Level): number[] | null {
  const count = r.int(L.ponds[0], L.ponds[1]);
  const ponds = strips(g, r, {
    count,
    length: count === 3 ? [3, 4] : L.length,
    edge: 0.6,
    straight: 0.55,
  });
  if (ponds.length < count) return null;
  const cells = g.fill(GRASS);
  for (const p of ponds) for (const i of p) cells[i] = POND;
  const land = g.cells.filter((i) => cells[i] === GRASS);
  const roomy = land.filter(
    (i) => BOARD.neighbors(i).filter((j) => cells[j] === GRASS).length >= 3,
  );
  if (!roomy.length) return null;
  const start = r.pick(roomy);
  const w = routes(BOARD, start, { open: (i) => cells[i] !== POND });
  const beds = scatter(r, BEDS, {
    from: land,
    gap: 2,
    apart: g.distance,
    fits: (i) => w.steps[i] >= 3,
  });
  if (beds.length < BEDS) return null;
  for (const b of beds) cells[b] = BED;
  cells[start] = BRAMBLE;
  return cells;
}

/** How many first stones lead to at least `goal`, stopping at `enough`. */
function openings(now: Garden, goal: number, enough: number): number {
  let n = 0;
  for (const i of choices(now).slice(0, 14)) {
    if (plan(pave(now, i), 8).score >= goal && ++n >= enough) break;
  }
  return n;
}

function judge(cells: number[], L: Level): Line | null {
  const now = begin(cells);
  const simple = Math.max(playOut(now, waller).score, playOut(now, quick).score);
  if (simple > 82 - L.lead[0]) return null;
  const rough = plan(now, 12);
  if (rough.steps.length < L.stones - 1 || rough.score - simple < L.lead[0] - 6) return null;
  const wide = plan(now, 60);
  const best = wide.score >= rough.score ? wide : rough;
  const lead = best.score - simple;
  if (lead < L.lead[0] || lead > L.lead[1]) return null;
  if (best.steps.length < L.stones || best.steps.length > 11) return null;
  if (best.score < 50 || best.score > 82) return null;
  const beds = tally(best.end.cells).beds;
  if (beds < 3 || beds > 5) return null;
  // No single stone should win most of the garden.
  let at = now;
  for (const i of best.steps) {
    const after = pave(at, i);
    if (after.safe - at.safe > best.score * 0.7) return null;
    at = after;
  }
  return best;
}

await fill('thornstop', {
  make(level, r) {
    const L = LEVELS[level];
    const cells = generate<number[] | null>(r, { make: (x) => lay(x, L), fallback: null });
    if (!cells) return null;
    const best = judge(cells, L);
    if (!best) return null;
    const target = Math.round(best.score * L.decent);
    if (openings(begin(cells), target, L.openings) < L.openings) return null;
    return write({ cells, target, best: best.steps });
  },
  same(p) {
    const map = [...p.split(' ')[0]];
    return [0, 1, 2, 3].map((w) => turnBoard(map, ROWS, COLS, w).join('')).sort()[0];
  },
});
