// Hands built from sets of three and one pair, as in mahjong and some rummy games.

/** A complete hand split into its sets and its pair. */
export interface Split<T> {
  /** Each set is three alike or a run of three. */
  sets: T[][];
  pair: T;
}

/** The best use of an unfinished hand. */
export interface Arrangement<T> {
  /** Finished sets. */
  sets: T[][];
  /** The kind held as the pair, or null. */
  pair: T | null;
  /** Two tiles that one more would finish. */
  partials: T[][];
  /** Tiles in no group. */
  loose: T[];
}

export interface SetRules<T> {
  /** Every kind of tile, in the order hands are sorted. */
  kinds: readonly T[];
  /** A copy in the order of `kinds`. */
  sort(hand: readonly T[]): T[];
  /** Whether `hand` is exactly `sets` sets and one pair. `sets` defaults to the number given. */
  complete(hand: readonly T[], sets?: number): boolean;
  /** Every way to split a complete hand, or none. */
  splits(hand: readonly T[], sets?: number): Split<T>[];
  /** The kinds that would complete `hand`, which is one tile short. */
  waits(hand: readonly T[], sets?: number): T[];
  /** Tiles still needed before the hand waits on one: -1 complete, 0 ready, 1 one away. */
  away(hand: readonly T[], sets?: number): number;
  /** The sets, pair, and partial sets that bring `hand` closest to complete. */
  arrange(hand: readonly T[], sets?: number): Arrangement<T>;
}

/**
 * For one suit: `best[p * TABLE_W + m]` is the most partial sets beside `m` sets,
 * with (`p` 1) or without the pair, or -1.
 */
type Table = number[];

const MOST_SETS = 5;
const TABLE_W = 6;

const blankTable = (): Table => new Array<number>(TABLE_W * 2).fill(-1);

/**
 * Rules for hands of sets of three and one pair, such as four sets and a pair
 * in mahjong. Each suit lists its kinds in order, so neighbors make runs.
 * `singles` only match their own kind. Up to five sets; `copies` is how many of each exist.
 */
export function setsAndPair<T>(
  suits: readonly (readonly T[])[],
  singles: readonly T[] = [],
  sets = 4,
  copies = 4,
): SetRules<T> {
  const kinds: T[] = [];
  const index = new Map<T, number>();
  // Each group is one suit, or one single kind.
  const groups: { from: number; size: number }[] = [];
  const groupOf: number[] = [];
  for (const list of [...suits, ...singles.map((s) => [s])]) {
    groups.push({ from: kinds.length, size: list.length });
    for (const k of list) {
      index.set(k, kinds.length);
      groupOf.push(groups.length - 1);
      kinds.push(k);
    }
  }
  const total = kinds.length;
  const end = (i: number) => groups[groupOf[i]].from + groups[groupOf[i]].size;

  const count = (hand: readonly T[]) => {
    const c = new Array<number>(total).fill(0);
    for (let i = 0; i < hand.length; i++) {
      const k = index.get(hand[i]);
      if (k !== undefined) c[k]++;
    }
    return c;
  };

  /** Whether everything from `i` on splits into sets. */
  const fits = (c: number[], i: number): boolean => {
    while (i < total && !c[i]) i++;
    if (i === total) return true;
    if (c[i] >= 3) {
      c[i] -= 3;
      const ok = fits(c, i);
      c[i] += 3;
      if (ok) return true;
    }
    if (i + 2 < end(i) && c[i + 1] && c[i + 2]) {
      c[i]--;
      c[i + 1]--;
      c[i + 2]--;
      const ok = fits(c, i);
      c[i]++;
      c[i + 1]++;
      c[i + 2]++;
      return ok;
    }
    return false;
  };

  const whole = (c: number[]) => {
    for (let i = 0; i < total; i++) {
      if (c[i] < 2) continue;
      c[i] -= 2;
      const ok = fits(c, 0);
      c[i] += 2;
      if (ok) return true;
    }
    return false;
  };

  const complete = (hand: readonly T[], n = sets) =>
    hand.length === n * 3 + 2 && whole(count(hand));

  const three = (i: number) => [kinds[i], kinds[i], kinds[i]];
  const run = (i: number) => [kinds[i], kinds[i + 1], kinds[i + 2]];

  const splits = (hand: readonly T[], n = sets): Split<T>[] => {
    if (hand.length !== n * 3 + 2) return [];
    const c = count(hand);
    const out: Split<T>[] = [];
    const now: T[][] = [];
    const walk = (i: number, pair: T) => {
      while (i < total && !c[i]) i++;
      if (i === total) {
        out.push({ sets: now.slice(), pair });
        return;
      }
      if (c[i] >= 3) {
        c[i] -= 3;
        now.push(three(i));
        walk(i, pair);
        now.pop();
        c[i] += 3;
      }
      if (i + 2 < end(i) && c[i + 1] && c[i + 2]) {
        c[i]--;
        c[i + 1]--;
        c[i + 2]--;
        now.push(run(i));
        walk(i, pair);
        now.pop();
        c[i]++;
        c[i + 1]++;
        c[i + 2]++;
      }
    };
    for (let i = 0; i < total; i++) {
      if (c[i] < 2) continue;
      c[i] -= 2;
      if (fits(c, 0)) walk(0, kinds[i]);
      c[i] += 2;
    }
    return out;
  };

  const waits = (hand: readonly T[], n = sets): T[] => {
    if (hand.length !== n * 3 + 1) return [];
    const c = count(hand);
    const out: T[] = [];
    for (let i = 0; i < total; i++) {
      if (c[i] >= copies) continue;
      const g = groups[groupOf[i]];
      let near = c[i] > 0;
      for (let j = Math.max(g.from, i - 2); !near && j <= i + 2 && j < g.from + g.size; j++)
        near = c[j] > 0;
      if (!near) continue;
      c[i]++;
      if (whole(c)) out.push(kinds[i]);
      c[i]--;
    }
    return out;
  };

  // Summaries of one suit, kept for the life of this run.
  const memo = new Map<string, Table>();

  const summarize = (c: number[], from: number, size: number): Table => {
    const out = blankTable();
    const stop = from + size;
    const walk = (i: number, m: number, t: number, p: number) => {
      while (i < stop && !c[i]) i++;
      if (i === stop) {
        const at = p * TABLE_W + m;
        if (t > out[at]) out[at] = t;
        return;
      }
      const room = m + t < MOST_SETS;
      if (m < MOST_SETS && c[i] >= 3) {
        c[i] -= 3;
        walk(i, m + 1, t, p);
        c[i] += 3;
      }
      if (m < MOST_SETS && i + 2 < stop && c[i + 1] && c[i + 2]) {
        c[i]--;
        c[i + 1]--;
        c[i + 2]--;
        walk(i, m + 1, t, p);
        c[i]++;
        c[i + 1]++;
        c[i + 2]++;
      }
      if (c[i] >= 2) {
        c[i] -= 2;
        if (!p) walk(i, m, t, 1);
        if (room) walk(i, m, t + 1, p);
        c[i] += 2;
      }
      if (room && i + 1 < stop && c[i + 1]) {
        c[i]--;
        c[i + 1]--;
        walk(i, m, t + 1, p);
        c[i]++;
        c[i + 1]++;
      }
      if (room && i + 2 < stop && c[i + 2]) {
        c[i]--;
        c[i + 2]--;
        walk(i, m, t + 1, p);
        c[i]++;
        c[i + 2]++;
      }
      c[i]--;
      walk(i, m, t, p);
      c[i]++;
    };
    walk(from, 0, 0, 0);
    return out;
  };

  const tableOf = (c: number[], from: number, size: number): Table => {
    let key = '';
    for (let i = from; i < from + size; i++) key += c[i];
    let hit = memo.get(key);
    if (!hit) {
      if (memo.size > 4000) memo.clear();
      hit = summarize(c, from, size);
      memo.set(key, hit);
    }
    return hit;
  };

  const away = (hand: readonly T[], n = sets): number => {
    const c = count(hand);
    const need = Math.min(n, MOST_SETS);
    let all = blankTable();
    all[0] = 0;
    for (const { from, size } of groups) {
      let any = false;
      for (let i = from; i < from + size && !any; i++) any = c[i] > 0;
      if (!any) continue;
      const one = tableOf(c, from, size);
      const next = blankTable();
      for (let a = 0; a < TABLE_W * 2; a++) {
        if (all[a] < 0) continue;
        const pa = a >= TABLE_W ? 1 : 0;
        const ma = a - pa * TABLE_W;
        for (let b = 0; b < (pa ? TABLE_W : TABLE_W * 2); b++) {
          if (one[b] < 0) continue;
          const pb = b >= TABLE_W ? 1 : 0;
          const m = Math.min(need, ma + b - pb * TABLE_W);
          const at = (pa + pb) * TABLE_W + m;
          const t = Math.min(need, all[a] + one[b]);
          if (t > next[at]) next[at] = t;
        }
      }
      all = next;
    }
    let best = 2 * need;
    for (let a = 0; a < TABLE_W * 2; a++) {
      if (all[a] < 0) continue;
      const p = a >= TABLE_W ? 1 : 0;
      const m = a - p * TABLE_W;
      const d = 2 * need - 2 * m - Math.min(all[a], need - m) - p;
      if (d < best) best = d;
    }
    return best;
  };

  const arrange = (hand: readonly T[], n = sets): Arrangement<T> => {
    const c = count(hand);
    const goal = away(hand, n);
    const need = Math.min(n, MOST_SETS);
    // Groups as [kind, start]: 0 three alike, 1 run, 2 pair, 3 two alike, 4 neighbors, 5 gap.
    const now: number[] = [];
    let found: number[] | null = null;
    let loose = 0;
    // Every tile in a group brings the hand one closer.
    const slack = hand.length - (2 * need + 1 - goal);
    const walk = (i: number, m: number, t: number, p: number, left: number): boolean => {
      while (i < total && !c[i]) i++;
      if (i === total) {
        if (2 * need - 2 * m - Math.min(t, need - m) - p !== goal) return false;
        found = now.slice();
        return true;
      }
      const stop = end(i);
      const take = (
        kind: number,
        a: number,
        b: number,
        d: number,
        dm: number,
        dt: number,
        dp: number,
      ) => {
        c[i] -= a;
        if (b) c[i + 1] -= b;
        if (d) c[i + 2] -= d;
        now.push(kind, i);
        const ok = walk(i, m + dm, t + dt, p + dp, left - a - b - d);
        now.length -= 2;
        c[i] += a;
        if (b) c[i + 1] += b;
        if (d) c[i + 2] += d;
        return ok;
      };
      const open = m + t < need;
      if (m < need) {
        if (c[i] >= 3 && take(0, 3, 0, 0, 1, 0, 0)) return true;
        if (i + 2 < stop && c[i + 1] && c[i + 2] && take(1, 1, 1, 1, 1, 0, 0)) return true;
      }
      if (!p && c[i] >= 2 && take(2, 2, 0, 0, 0, 0, 1)) return true;
      if (open) {
        if (c[i] >= 2 && take(3, 2, 0, 0, 0, 1, 0)) return true;
        if (i + 1 < stop && c[i + 1] && take(4, 1, 1, 0, 0, 1, 0)) return true;
        if (i + 2 < stop && c[i + 2] && take(5, 1, 0, 1, 0, 1, 0)) return true;
      }
      if (loose >= slack) return false;
      // The tiles left can't close the gap.
      const short = 2 * need - 2 * m - Math.min(t, need - m) - p - goal;
      if (short > left) return false;
      c[i]--;
      loose++;
      const ok = walk(i, m, t, p, left - 1);
      loose--;
      c[i]++;
      return ok;
    };
    walk(0, 0, 0, 0, hand.length);
    const out: Arrangement<T> = { sets: [], pair: null, partials: [], loose: [] };
    const list: number[] = found ?? [];
    for (let k = 0; k < list.length; k += 2) {
      const kind = list[k];
      const i = list[k + 1];
      const use = (j: number, by = 1) => {
        c[j] -= by;
        return kinds[j];
      };
      if (kind === 0) out.sets.push([use(i), use(i), use(i)]);
      else if (kind === 1) out.sets.push([use(i), use(i + 1), use(i + 2)]);
      else if (kind === 2) out.pair = use(i, 2);
      else if (kind === 3) out.partials.push([use(i), use(i)]);
      else if (kind === 4) out.partials.push([use(i), use(i + 1)]);
      else out.partials.push([use(i), use(i + 2)]);
    }
    for (let i = 0; i < total; i++) for (let k = 0; k < c[i]; k++) out.loose.push(kinds[i]);
    return out;
  };

  return {
    kinds,
    sort: (hand) => hand.slice().sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0)),
    complete,
    splits,
    waits,
    away,
    arrange,
  };
}
