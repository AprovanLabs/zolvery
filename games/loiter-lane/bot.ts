import { bestOf, type Random, type Strength } from 'zolvery';
import { choices, SET, type State } from './rules';

/** `runs` caps the playouts per stop tried, and `work` the moves played out in all. */
const LEVELS: Record<Strength, { tries: number; runs: number; work: number; noise: number }> = {
  easy: { tries: 0, runs: 0, work: 0, noise: 3 },
  medium: { tries: 4, runs: 2, work: 240, noise: 4 },
  hard: { tries: 8, runs: 12, work: 1200, noise: 0.1 },
};

/**
 * Tries the likeliest stops by playing the rest of the stroll out a few
 * times, with every walker taking sensible steps.
 */
export function choose(s: State, me: number, strength: Strength, random: Random): number {
  const all = choices(s);
  if (all.length === 1) return all[0];
  const { kinds, worth } = s;
  const n = worth.length;
  const seats = s.points.length;
  const owner = s.walkers.map((w) => w.seat);
  const W = owner.length;
  const at = new Array<number>(W).fill(0);
  const left = new Array<number>(W).fill(0);
  const used = new Array<number>(n).fill(0);
  const pts = new Array<number>(seats).fill(0);
  const far = new Array<number>(seats).fill(-1);
  const cnt = new Array<number>(seats * 3).fill(0);

  const reset = () => {
    for (let w = 0; w < W; w++) {
      at[w] = s.walkers[w].at;
      left[w] = s.walkers[w].left;
    }
    far.fill(-1);
    for (let i = 0; i < n; i++) {
      const o = s.taken[i];
      used[i] = o < 0 ? 0 : 1;
      if (o >= 0) far[o] = i;
    }
    for (let o = 0; o < seats; o++) {
      const f = s.finds[o];
      cnt[o * 3] = f[0];
      cnt[o * 3 + 1] = f[1];
      cnt[o * 3 + 2] = f[2];
      pts[o] = s.points[o] + SET * Math.min(f[0], f[1], f[2]);
    }
  };

  /** What stop `i` is worth to `o`, with credit toward a set while `spare` stops remain. */
  const value = (o: number, i: number, spare: number) => {
    const b = o * 3;
    const k = kinds[i];
    const mine = cnt[b + k];
    const x = cnt[b + ((k + 1) % 3)];
    const y = cnt[b + ((k + 2) % 3)];
    const low = Math.min(x, y);
    const high = Math.max(x, y);
    if (mine < low) return worth[i] + SET;
    if (mine < high) return worth[i] + (spare >= 1 ? SET * 0.4 : 0);
    if (mine === high) return worth[i] + (spare >= 2 ? SET * 0.15 : 0);
    return worth[i];
  };
  const spareOf = (o: number) => {
    let t = -1;
    for (let w = 0; w < W; w++) if (owner[w] === o) t += left[w];
    return t;
  };
  const appeal = (w: number, i: number, spare: number) => {
    const d = i - (at[w] < 0 ? -1 : at[w]);
    return value(owner[w], i, spare) - (left[w] > 1 ? d * 0.45 : 0);
  };
  const take = (w: number, i: number) => {
    const o = owner[w];
    const b = o * 3;
    const k = kinds[i];
    at[w] = i;
    left[w]--;
    used[i] = 1;
    if (i > far[o]) far[o] = i;
    pts[o] += worth[i];
    if (cnt[b + k] < cnt[b + ((k + 1) % 3)] && cnt[b + k] < cnt[b + ((k + 2) % 3)]) pts[o] += SET;
    cnt[b + k]++;
  };

  reset();
  const level = LEVELS[strength];
  const spare0 = spareOf(me);
  const rated = all.map((i) => ({ i, v: appeal(s.mover, i, spare0) }));
  if (!level.tries) return bestOf(rated, (r) => r.v + random.next() * level.noise)!.i;
  rated.sort((a, b) => b.v - a.v);
  const tries = rated.slice(0, level.tries).map((r) => r.i);
  let ahead = 0;
  for (let w = 0; w < W; w++) ahead += left[w];
  const runs = Math.max(1, Math.min(level.runs, Math.floor(level.work / (tries.length * ahead))));

  // Every candidate meets the same whims.
  const whims: number[][] = [];
  for (let r = 0; r < runs; r++) whims.push(worth.map(() => (r === 0 ? 0 : random.next() * 2)));

  let best = tries[0];
  let top = -Infinity;
  for (const first of tries) {
    let total = random.next() * level.noise * runs;
    for (const whim of whims) {
      reset();
      take(s.mover, first);
      let end = n - 1;
      for (;;) {
        while (end >= 0 && used[end]) end--;
        let w = -1;
        for (let j = 0; j < W; j++) {
          if (!left[j]) continue;
          if (at[j] >= end) left[j] = 0;
          else if (w < 0 || at[j] < at[w]) w = j;
        }
        if (w < 0) break;
        const spare = spareOf(owner[w]);
        let pick = -1;
        let high = -Infinity;
        let seen = 0;
        for (let i = at[w] < 0 ? 0 : at[w] + 1; i <= end; i++) {
          if (used[i]) continue;
          const v = appeal(w, i, spare) + whim[i];
          if (v > high) {
            high = v;
            pick = i;
          }
          if (++seen >= 8 && left[w] > 1) break;
        }
        take(w, pick);
      }
      let rival = -Infinity;
      let sum = 0;
      let won = true;
      for (let o = 0; o < seats; o++) {
        if (o === me) continue;
        sum += pts[o];
        if (pts[o] > rival) rival = pts[o];
        if (pts[o] > pts[me] || (pts[o] === pts[me] && far[o] < far[me])) won = false;
      }
      total += pts[me] - (rival + sum / (seats - 1)) / 2 + (won ? 1 : 0);
    }
    if (total > top) {
      top = total;
      best = first;
    }
  }
  return best;
}
