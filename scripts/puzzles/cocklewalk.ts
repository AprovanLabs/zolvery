// Generates sandbars for Cocklewalk and finds the best walk over each.
// Sandbars are kept when planning beats grabbing the nearest good shells.
import { bestOf, flood, generate, type Random, type Strength, turnBoard } from 'zolvery';
import { g, grab, N, type Sandbar, TOP, walk, write } from '../../games/cocklewalk/sandbar';
import { fill, sameBoard } from './bank';
import { beam, bestWalk, type Found, seek, wander } from './cocklewalk/solve';
import { relief, steepest } from './cocklewalk/terrain';

/** Eighteen shells worth 54 points in all. */
const SHELLS = [1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5];

const EACH = g.size / TOP;

interface Level {
  peaks: [number, number];
  rough: number;
  steep: number;
  /** Least lead of the best walk over grabbing and over seeking from the obvious start. */
  overGrab: number;
  overSeek: number;
  /** Least lead over seeking from the start that suits it best. */
  overAny: number;
  /** How far the obvious start may trail the best one. */
  lure: [number, number];
  /** Share of the best score asked for as par. */
  par: number;
}

const LEVELS: Record<Strength, Level> = {
  easy: {
    peaks: [1, 1],
    rough: 0.15,
    steep: 2,
    overGrab: 10,
    overSeek: 4,
    overAny: 1,
    lure: [0, 4],
    par: 0.7,
  },
  medium: {
    peaks: [1, 2],
    rough: 0.3,
    steep: 2,
    overGrab: 14,
    overSeek: 8,
    overAny: 4,
    lure: [2, 12],
    par: 0.75,
  },
  hard: {
    peaks: [2, 3],
    rough: 0.45,
    steep: 3,
    overGrab: 16,
    overSeek: 10,
    overAny: 6,
    lure: [4, 16],
    par: 0.8,
  },
};

function land(random: Random, L: Level): number[] | null {
  return generate<number[] | null>(random, {
    tries: 30,
    fallback: null,
    make: (r) => relief(g, r, { levels: TOP, peaks: r.int(...L.peaks), rough: L.rough }),
    playable: (h) =>
      !!h &&
      steepest(g, h) <= L.steep &&
      // The summit holds together.
      flood(g, h.indexOf(TOP), (i) => h[i] === TOP).length === EACH - 1,
  });
}

function strew(random: Random, heights: number[]): Sandbar {
  const shells = g.fill(0);
  // Shells on half the squares of every height, so the whole climb matters.
  const values = random.shuffle(SHELLS);
  for (let h = 1; h <= TOP; h++) {
    const spots = random.shuffle(g.cells.filter((i) => heights[i] === h));
    for (const i of spots.slice(0, EACH / 2)) shells[i] = values.pop()!;
  }
  return { heights, shells };
}

/** Where a newcomer starts: the richest shell, the lower one on a tie. */
const obvious = (bar: Sandbar) => bestOf(g.cells, (i) => bar.shells[i] * 10 - bar.heights[i])!;

function judge(bar: Sandbar, L: Level, random: Random): (Found & { gap: number }) | null {
  const { shells } = bar;
  // No corner of the sandbar is bare.
  for (const c of [0, 4, 24, 28]) if (![c, c + 1, c + 6, c + 7].some((i) => shells[i])) return null;
  const quick = beam(bar, 12).score;
  // Turning the sandbar can break a tie another way.
  const grabbed = Math.max(
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((way) => {
      const t = {
        heights: turnBoard(bar.heights, N, N, way),
        shells: turnBoard(shells, N, N, way),
      };
      return walk(t, grab(t)).score;
    }),
  );
  if (quick - grabbed < L.overGrab - 2) return null;
  const first = obvious(bar);
  const sought = seek(bar, first).score;
  if (quick - sought < L.overSeek - 2) return null;
  const any = Math.max(...g.cells.filter((i) => shells[i]).map((i) => seek(bar, i).score));
  if (quick - any < L.overAny - 2) return null;
  const best = bestWalk(bar);
  if (!best || best.score < 36 || best.path.length < 14) return null;
  if (best.score - grabbed < L.overGrab || best.score - sought < L.overSeek) return null;
  if (best.score - any < L.overAny) return null;
  const lured = bestWalk(bar, { from: [first] });
  if (!lured) return null;
  const cost = best.score - lured.score;
  if (cost < L.lure[0] || cost > L.lure[1]) return null;
  if (best.score < 2 * wander(bar, random)) return null;
  return { ...best, gap: best.score - any + (best.score - sought) / 2 };
}

await fill('cocklewalk', {
  make(level, random) {
    const L = LEVELS[level];
    const heights = land(random, L);
    if (!heights) return null;
    const kept = generate<{ bar: Sandbar; found: Found & { gap: number } } | null>(random, {
      tries: 6,
      fallback: null,
      make: (r) => {
        const bar = strew(r, heights);
        const found = judge(bar, L, r);
        return found && { bar, found };
      },
      score: (k) => k!.found.gap,
      enough: L.overAny + L.overSeek / 2 + 4,
    });
    if (!kept) return null;
    const { bar, found } = kept;
    return write(bar, Math.round(found.score * L.par), found.path);
  },
  same: (p) => sameBoard(p.split(' ')[0]),
});
