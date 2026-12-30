// Groups of items that add up to a total, for fishing games and cribbage.
import { budget } from './search';

/**
 * Every group of items whose values add up to `total`, smaller groups first.
 * Values must be positive. `most` caps how many groups come back.
 */
export function sumsTo<T>(
  items: readonly T[],
  total: number,
  value: (item: T) => number,
  most = 60,
): T[][] {
  const order = items
    .map((item) => ({ item, v: value(item) }))
    .filter((x) => x.v > 0 && x.v <= total)
    .sort((a, b) => b.v - a.v);
  const out: T[][] = [];
  const now: T[] = [];
  const left = budget(2000);
  const walk = (from: number, rest: number) => {
    if (rest === 0) {
      out.push(now.slice());
      return;
    }
    for (let i = from; i < order.length && out.length < most && !left.done; i++) {
      const { item, v } = order[i];
      if (v > rest) continue;
      left.spend();
      now.push(item);
      walk(i + 1, rest - v);
      now.pop();
    }
  };
  if (total > 0) walk(0, total);
  return out.sort((a, b) => a.length - b.length);
}

/** Splits items into groups that each add up to `total`, or returns null when they can't be. */
export function splitSums<T>(
  items: readonly T[],
  total: number,
  value: (item: T) => number,
): T[][] | null {
  const order = items.map((item) => ({ item, v: value(item) })).sort((a, b) => b.v - a.v);
  const n = order.length;
  let sum = 0;
  for (const x of order) {
    if (x.v <= 0 || x.v > total) return null;
    sum += x.v;
  }
  if (!n || total <= 0 || sum % total !== 0) return null;
  const used: boolean[] = order.map(() => false);
  const groups: T[][] = [];
  const left = budget(2000);
  const fill = (from: number, rest: number, group: T[]): boolean => {
    if (rest === 0) {
      groups.push(group.slice());
      if (next()) return true;
      groups.pop();
      return false;
    }
    let tried = -1;
    for (let i = from; i < n && !left.done; i++) {
      const { item, v } = order[i];
      if (used[i] || v > rest || v === tried) continue;
      left.spend();
      tried = v;
      used[i] = true;
      group.push(item);
      if (fill(i + 1, rest - v, group)) return true;
      group.pop();
      used[i] = false;
    }
    return false;
  };
  const next = (): boolean => {
    const i = used.indexOf(false);
    if (i < 0) return true;
    used[i] = true;
    if (fill(i + 1, total - order[i].v, [order[i].item])) return true;
    used[i] = false;
    return false;
  };
  return next() ? groups : null;
}
