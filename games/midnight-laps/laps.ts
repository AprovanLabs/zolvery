// Someone is doing laps of a garden path in the dark, always the same way
// round and at their own steady pace.
import type { Random } from 'zolvery';

export const N = 6;
export const RUNNERS = [
  { name: 'Tortoise', pace: 1 },
  { name: 'Cat', pace: 2 },
  { name: 'Dog', pace: 3 },
];
/** Tracks older than this many turns have faded. */
export const FADE = 5;
export const LOOKS = 5;
export const ROUNDS = 3;

const at = (r: number, c: number) => r * N + c;
function loop(corners: [number, number][]): number[] {
  const out: number[] = [];
  corners.forEach(([r, c], i) => {
    const [r2, c2] = corners[(i + 1) % corners.length];
    while (r !== r2 || c !== c2) {
      out.push(at(r, c));
      r += Math.sign(r2 - r);
      c += Math.sign(c2 - c);
    }
  });
  return out;
}

/** Garden paths, each a loop of cells. */
export const PATHS: number[][] = [
  loop([
    [0, 0],
    [0, 5],
    [5, 5],
    [5, 0],
  ]),
  loop([
    [0, 0],
    [0, 5],
    [2, 5],
    [2, 3],
    [5, 3],
    [5, 0],
  ]),
  loop([
    [1, 0],
    [1, 2],
    [0, 2],
    [0, 5],
    [4, 5],
    [4, 3],
    [5, 3],
    [5, 0],
  ]),
  loop([
    [0, 1],
    [0, 4],
    [1, 4],
    [1, 5],
    [4, 5],
    [4, 4],
    [5, 4],
    [5, 1],
    [4, 1],
    [4, 0],
    [1, 0],
    [1, 1],
  ]),
  loop([
    [0, 0],
    [0, 3],
    [2, 3],
    [2, 5],
    [5, 5],
    [5, 2],
    [3, 2],
    [3, 0],
  ]),
  loop([
    [0, 0],
    [0, 2],
    [2, 2],
    [2, 5],
    [5, 5],
    [5, 0],
  ]),
];

export interface Runner {
  who: number;
  /** Place along the path at turn 0. */
  start: number;
  way: 1 | -1;
}
/** What one look found: tracks `age` turns old at turn `t`, or -1 for none. */
export interface Clue {
  spot: number;
  t: number;
  age: number;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

export const where = (r: Runner, len: number, t: number) =>
  mod(r.start + r.way * RUNNERS[r.who].pace * t, len);

/** 0 when the runner is there, the age of its tracks, or -1. */
export function tracks(r: Runner, len: number, t: number, spot: number): number {
  const back = mod((where(r, len, t) - spot) * r.way, len);
  if (!back) return 0;
  const age = Math.ceil(back / RUNNERS[r.who].pace);
  return age > FADE ? -1 : age;
}

export function everyone(len: number): Runner[] {
  const out: Runner[] = [];
  for (let who = 0; who < RUNNERS.length; who++)
    for (let start = 0; start < len; start++)
      for (const way of [1, -1] as const) out.push({ who, start, way });
  return out;
}

export const fits = (r: Runner, len: number, clues: readonly Clue[]) =>
  clues.every((c) => tracks(r, len, c.t, c.spot) === c.age);

export const suspects = (len: number, clues: readonly Clue[]) =>
  everyone(len).filter((r) => fits(r, len, clues));

/** The look that leaves the fewest possibilities. */
export function wisest(len: number, clues: readonly Clue[], t: number): number {
  const all = suspects(len, clues);
  let best = 0;
  let least = Infinity;
  for (let spot = 0; spot < len; spot++) {
    const n = [0, 0, 0, 0, 0, 0, 0];
    for (const r of all) n[tracks(r, len, t, spot) + 1]++;
    let cost = 0;
    for (let k = 0; k < n.length; k++) if (k !== 1) cost += n[k] * n[k];
    if (cost < least) [best, least] = [spot, cost];
  }
  return best;
}

export interface Round {
  path: number;
  runner: Runner;
  first: Clue;
}

export function night(random: Random): Round[] {
  const paths = random.shuffle(PATHS.map((_, i) => i));
  // Any animal may be out each round, so one round gives nothing away about the next.
  const order = Array.from({ length: ROUNDS }, () => random.int(0, RUNNERS.length - 1));
  return order.map((who, i) => {
    const len = PATHS[paths[i]].length;
    let kept: Round | null = null;
    let most = -1;
    for (let k = 0; k < 6; k++) {
      const runner: Runner = {
        who,
        start: random.int(0, len - 1),
        way: random.next() < 0.5 ? 1 : -1,
      };
      const pace = RUNNERS[who].pace;
      const back = random.int(pace + 1, Math.min(len - 1, pace * 3));
      const spot = mod(runner.start - runner.way * back, len);
      const first = { spot, t: 0, age: tracks(runner, len, 0, spot) };
      const open = new Set(suspects(len, [first]).map((r) => where(r, len, 0))).size;
      if (open > most) [kept, most] = [{ path: paths[i], runner, first }, open];
      if (open >= 6) break;
    }
    return kept!;
  });
}
