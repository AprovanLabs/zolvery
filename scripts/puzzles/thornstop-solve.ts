// Plays Thornstop gardens to judge them.
import { planTurn, type Random } from 'zolvery';
import {
  BED,
  BOARD,
  choices,
  type Garden,
  GRASS,
  pave,
  quick,
  seeded,
  worth,
} from '../../games/thornstop/garden';

export interface Line {
  steps: number[];
  score: number;
  end: Garden;
}

const lineOf = (end: Garden, steps: number[]): Line => ({ steps, score: end.safe, end });

/** Plays a garden out with one chooser. */
export function playOut(now: Garden, pick: (now: Garden) => number): Line {
  const steps: number[] = [];
  while (now.reach.length) {
    const i = pick(now);
    steps.push(i);
    now = pave(now, i);
  }
  return lineOf(now, steps);
}

export const careless = (now: Garden, random: Random) =>
  playOut(now, (n) => random.pick(choices(n)));

/** Walls in the flower bed the brambles reach first, then the next. */
export function waller(now: Garden): number {
  for (const bed of now.reach) {
    if (now.cells[bed] !== BED || now.when[bed] < 2) continue;
    const ring = BOARD.neighbors(bed).filter((j) => now.cells[j] === GRASS);
    if (ring.length) return ring.sort((a, b) => now.when[a] - now.when[b])[0];
  }
  return choices(now)[0];
}

/** The better of the two simple players. */
export function simple(now: Garden): Line {
  const a = playOut(now, waller);
  const b = playOut(now, quick);
  return a.score > b.score ? a : b;
}

/**
 * What a half-played garden promises: points saved, a share of what is still
 * in reach that grows with the time left to save it, less the width of the front.
 */
function hope(now: Garden): number {
  if (!now.reach.length) return now.safe;
  let s = now.safe - now.next.length * 3;
  for (const i of now.reach) s += worth(now.cells[i]) * (0.2 + Math.min(now.when[i], 8) / 10);
  return s;
}

/** Stones worth trying: near a front or beside a seed. Others can wait a turn. */
export function likely(now: Garden): number[] {
  return choices(now).filter(
    (i, k) => k < 6 || now.when[i] <= 3 || BOARD.neighbors(i).some((j) => seeded(now.cells[j])),
  );
}

interface Try {
  now: Garden;
  path: number[];
}

/** The longest plan `planTurn` makes. */
const DEPTH = 12;

/** Beam search for a strong line from `now`. */
export function plan(now: Garden, width = 24, random?: Random): Line {
  let best: Try | null = now.reach.length ? null : { now, path: [] };
  let roots: Try[] = now.reach.length ? [{ now, path: [] }] : [];
  while (roots.length) {
    const far: { t: Try; v: number }[] = [];
    const share = Math.max(1, Math.ceil(width / roots.length));
    for (const root of roots) {
      planTurn<Try, number>(root, {
        moves: (t) => likely(t.now),
        apply: (t, i) => ({ now: pave(t.now, i), path: t.path.concat([i]) }),
        score: (t) => {
          const v = hope(t.now);
          if (t === root) return v;
          if (!t.now.reach.length) {
            if (!best || t.now.safe > best.now.safe) best = t;
          } else if (t.path.length - root.path.length >= DEPTH) far.push({ t, v });
          return v;
        },
        key: (t) => String.fromCharCode(...t.now.cells),
        nodes: 1e7,
        depth: DEPTH,
        width: share,
        random,
      });
    }
    // Carry the most promising unfinished lines on.
    far.sort((a, b) => b.v - a.v);
    roots = far.slice(0, Math.min(width, 4)).map((f) => f.t);
  }
  const end = best as unknown as Try;
  return lineOf(end.now, end.path);
}
