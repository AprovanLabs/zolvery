// A fruit stall in rows and columns. You reach in from the front, the bottom
// row, and after each pick the monkey takes the best mango touching the gap.
import { grid, type Random } from 'zolvery';

export const COLS = 4;
export const ROWS = 4;
export const g = grid(ROWS, COLS);
export const TOTAL = (g.size * (g.size + 1)) / 2;

/** The mango at the front of each column, or -1. */
export function front(left: readonly number[]): number[] {
  const out: number[] = [];
  for (let c = 0; c < COLS; c++) {
    let at = -1;
    for (let r = ROWS - 1; r >= 0 && at < 0; r--) if (left[g.at(r, c)]) at = g.at(r, c);
    out.push(at);
  }
  return out;
}

/** What the monkey takes after you take `i`, or -1. */
export function snatch(left: readonly number[], i: number): number {
  let best = -1;
  for (const j of g.neighbors(i)) if (left[j] && (best < 0 || left[j] > left[best])) best = j;
  return best;
}

export interface Tally {
  left: number[];
  mine: number[];
  theirs: number[];
  score: number;
  lost: number;
}

export function tally(stall: readonly number[], picks: readonly number[]): Tally {
  const t: Tally = { left: stall.slice(), mine: [], theirs: [], score: 0, lost: 0 };
  for (const i of picks) {
    t.score += t.left[i];
    t.left[i] = 0;
    t.mine.push(i);
    const j = snatch(t.left, i);
    t.theirs.push(j);
    if (j >= 0) {
      t.lost += t.left[j];
      t.left[j] = 0;
    }
  }
  return t;
}

export const cleared = (t: Tally) => t.left.every((v) => !v);

/** The best picks from here on, found by trying every order. */
export function best(left: readonly number[]): { score: number; picks: number[] } {
  // Neighbors of each cell, most valuable first.
  const near = g.cells.map((i) =>
    g
      .neighbors(i)
      .filter((j) => left[j])
      .sort((a, b) => left[b] - left[a]),
  );
  const memo = new Map<number, number>();
  const choice = new Map<number, number>();
  const after = (m: number, i: number) => {
    m &= ~(1 << i);
    const list = near[i];
    for (let k = 0; k < list.length; k++) if (m & (1 << list[k])) return m & ~(1 << list[k]);
    return m;
  };
  const solve = (m: number): number => {
    if (!m) return 0;
    const known = memo.get(m);
    if (known !== undefined) return known;
    let top = -1;
    let pick = -1;
    for (let c = 0; c < COLS; c++) {
      let i = (ROWS - 1) * COLS + c;
      while (i >= 0 && !(m & (1 << i))) i -= COLS;
      if (i < 0) continue;
      const v = left[i] + solve(after(m, i));
      if (v > top) {
        top = v;
        pick = i;
      }
    }
    memo.set(m, top);
    choice.set(m, pick);
    return top;
  };
  let m = 0;
  for (const i of g.cells) if (left[i]) m |= 1 << i;
  const score = solve(m);
  const picks: number[] = [];
  while (m) {
    const i = choice.get(m)!;
    picks.push(i);
    m = after(m, i);
  }
  return { score, picks };
}

/** What grabbing by a simple rule earns. */
export function greedy(stall: readonly number[], wary: boolean): number {
  const left = stall.slice();
  let score = 0;
  for (;;) {
    let pick = -1;
    let top = -Infinity;
    for (const i of front(left)) {
      if (i < 0) continue;
      const j = snatch(left, i);
      const v = left[i] - (wary && j >= 0 ? left[j] : 0);
      if (v > top) {
        top = v;
        pick = i;
      }
    }
    if (pick < 0) return score;
    score += left[pick];
    left[pick] = 0;
    const j = snatch(left, pick);
    if (j >= 0) left[j] = 0;
  }
}

/** A stall where grabbing the obvious mango falls well short. */
export function stock(random: Random): { stall: number[]; best: number[] } {
  const values = g.cells.map((i) => i + 1);
  let kept = { stall: values as number[], best: [] as number[] };
  let gap = -1;
  for (let tries = 0; tries < 12; tries++) {
    const stall = random.shuffle(values);
    const easy = Math.max(greedy(stall, false), greedy(stall, true));
    const b = best(stall);
    const d = b.score - easy;
    if (d > gap) {
      gap = d;
      kept = { stall, best: b.picks };
    }
    if (d >= 8 && b.score > TOTAL / 2) return { stall, best: b.picks };
  }
  return kept;
}
