// Exact answers for Back for Supper.
import {
  between,
  type Day,
  FLAGS,
  greedy,
  habit,
  open,
  walk,
} from '../../games/back-for-supper/walk';

export interface Tour {
  /** Flags visited, one bit each. */
  set: number;
  count: number;
  score: number;
  /** Minutes of the quickest round trip. */
  time: number;
  steps: number[];
}

/** The quickest round trip through every set of flags. */
export function tours(d: Day): Tour[] {
  const N = 1 << FLAGS;
  const far = new Float64Array(N * FLAGS).fill(Infinity);
  const back = new Int8Array(N * FLAGS).fill(-1);
  const c = (a: number, b: number) => between(d, a + 1, b + 1);
  for (let i = 0; i < FLAGS; i++) far[(1 << i) * FLAGS + i] = between(d, 0, i + 1);
  const out: Tour[] = [];
  for (let m = 1; m < N; m++) {
    let time = Infinity;
    let end = -1;
    let score = 0;
    let count = 0;
    for (let i = 0; i < FLAGS; i++) {
      if (!(m & (1 << i))) continue;
      score += d.worth[i + 1];
      count++;
      const here = far[m * FLAGS + i];
      const all = here + between(d, i + 1, 0);
      if (all < time) {
        time = all;
        end = i;
      }
      for (let j = 0; j < FLAGS; j++) {
        if (m & (1 << j)) continue;
        const k = (m | (1 << j)) * FLAGS + j;
        const t = here + c(i, j);
        if (t < far[k]) {
          far[k] = t;
          back[k] = i;
        }
      }
    }
    const steps: number[] = [];
    for (let s = m, i = end; i >= 0; ) {
      steps.unshift(i + 1);
      const p = back[s * FLAGS + i];
      s &= ~(1 << i);
      i = p;
    }
    out.push({ set: m, count, score, time, steps });
  }
  return out;
}

/** Tours that fit the daylight, best first. */
export const ranked = (all: readonly Tour[], daylight: number) =>
  all.filter((t) => t.time <= daylight).sort((a, b) => b.score - a.score || a.time - b.time);

/** Habits a hurried player follows. */
export const HABITS = {
  /** Most points per minute of walking there. */
  rate: (d: Day) => greedy(d),
  /** Most points per minute added to the round trip. */
  detour: (d: Day) => habit(d, (w, _, e) => w / Math.max(1, e)),
  richest: (d: Day) => habit(d, (w, t) => w * 1000 - t),
  nearest: (d: Day) => habit(d, (w, t) => -t * 10 + w),
  /** Tries every first flag and hurries on from each. */
  tried: (d: Day) =>
    open(d, [])
      .map((s) => greedy(d, [s]))
      .reduce((a, b) => (walk(d, b).score > walk(d, a).score ? b : a)),
};
