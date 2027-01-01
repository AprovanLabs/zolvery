// Plays Thornstop gardens to judge them.
import { planTurn, type Random, routes } from 'zolvery';
import {
  BED,
  BOARD,
  choices,
  type Garden,
  GRASS,
  open,
  pave,
  quick,
  tally,
  thorny,
} from '../../games/thornstop/garden';

export interface Line {
  steps: number[];
  score: number;
  end: Garden;
}

/** Plays a garden out with one chooser. */
export function playOut(now: Garden, pick: (now: Garden) => number, steps: number[] = []): Line {
  const out = steps.slice();
  while (now.reach.length) {
    const i = pick(now);
    out.push(i);
    now = pave(now, i);
  }
  return { steps: out, score: tally(now.cells).score, end: now };
}

export const careless = (now: Garden, random: Random) =>
  playOut(now, (n) => random.pick(choices(n)));

const ways = (now: Garden) =>
  routes(
    BOARD,
    now.cells.flatMap((v, i) => (thorny(v) ? [i] : [])),
    { open: (i) => open(now.cells[i]) },
  );

/** Walls in the flower bed the brambles reach first, then the next. */
export function waller(now: Garden): number {
  const list = choices(now);
  const w = ways(now);
  for (const bed of now.reach) {
    if (now.cells[bed] !== BED) continue;
    const ring = BOARD.neighbors(bed).filter((j) => now.cells[j] === GRASS);
    if (ring.length) return ring.sort((a, b) => w.steps[a] - w.steps[b])[0];
  }
  return list[0];
}

/** What a half-played garden promises: points saved, and hope for what is still far off. */
function hope(now: Garden): number {
  if (!now.reach.length) return now.safe;
  const w = ways(now);
  let s = now.safe - now.next.length * 1.5;
  for (const i of now.reach) {
    const d = Math.min(w.steps[i], 8);
    s += (now.cells[i] === BED ? 10 : 1) * (d / 12);
  }
  return s;
}

interface Try {
  now: Garden;
  path: number[];
}

/** Beam search for a strong line from `now`, which `steps` led to. */
export function plan(now: Garden, width = 24, steps: readonly number[] = []): Line {
  let cur: Try = { now, path: steps.slice() };
  let best: Try | null = null;
  while (cur.now.reach.length) {
    let far: Try | null = null;
    let top = -Infinity;
    planTurn<Try, number>(cur, {
      moves: ({ now: n }) => {
        if (!n.reach.length) return [];
        const w = ways(n);
        const list = choices(n);
        // Stones far from the front can wait a turn.
        const near = list.filter((i) => w.steps[i] <= 5);
        return near.length ? near : list;
      },
      apply: (t, i) => ({ now: pave(t.now, i), path: t.path.concat([i]) }),
      score: (t) => {
        const v = hope(t.now);
        if (t === cur) return v;
        if (!t.now.reach.length) {
          if (!best || t.now.safe > best.now.safe) best = t;
        } else if (t.path.length - cur.path.length >= 12 && v > top) [far, top] = [t, v];
        return v;
      },
      key: (t) => t.now.cells.join(''),
      nodes: 200000,
      depth: 12,
      width,
    });
    if (!far) break;
    cur = far;
  }
  const end = best as Try | null;
  return end
    ? { steps: end.path, score: end.now.safe, end: end.now }
    : playOut(cur.now, quick, cur.path);
}
