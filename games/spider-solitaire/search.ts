// Looks ahead in a Spider deal with every card known.
import { DEAL, joins, moves, rank, runOf, type Step, suit, type Table, top } from './rules';

export interface Pos extends Table {
  /** Cards still to deal. */
  spare: number;
  up: Pos | null;
  step: Step | null;
  first: Step | null;
  depth: number;
  score: number;
  value: number;
}

export type Layout = Table & { stock: number[] };

export const rootOf = (t: Layout): Pos => ({
  cols: t.cols,
  down: t.down,
  home: t.home,
  spare: t.stock.length,
  up: null,
  step: null,
  first: null,
  depth: 0,
  score: 0,
  value: 0,
});

export function keyOf(p: Table & { spare: number }) {
  const cols: string[] = [];
  for (let i = 0; i < p.cols.length; i++) {
    let k = String.fromCharCode(65 + p.down[i]);
    for (const c of p.cols[i]) k += String.fromCharCode(97 + c);
    cols.push(k);
  }
  // While cards wait to be dealt, the order of columns matters.
  if (!p.spare) cols.sort();
  return `${p.spare}:${cols.join(',')}`;
}

function settle(q: Pos, i: number) {
  let col = q.cols[i];
  const c = top(col);
  if (c >= 0 && rank(c) === 0 && runOf(col, q.down[i]) === 13) {
    col = q.cols[i] = col.slice(0, col.length - 13);
    q.home = q.home.concat(suit(c));
  }
  if (q.down[i] > 0 && q.down[i] === col.length) q.down[i]--;
}

export function after(p: Pos, m: Step, stock: number[]): Pos {
  const q: Pos = {
    cols: p.cols.slice(),
    down: p.down.slice(),
    home: p.home,
    spare: p.spare,
    up: p,
    step: m,
    first: p.first ?? m,
    depth: p.depth + 1,
    score: 0,
    value: 0,
  };
  const [from, to, n] = m;
  if (!n) {
    for (let i = 0; i < q.cols.length; i++) {
      q.cols[i] = q.cols[i].concat(stock[--q.spare]);
      settle(q, i);
    }
    return q;
  }
  const col = p.cols[from];
  const cut = col.length - n;
  q.cols[from] = col.slice(0, cut);
  q.cols[to] = p.cols[to].concat(col.slice(cut));
  settle(q, to);
  settle(q, from);
  return q;
}

/** How promising a position looks. */
export function rate(p: Table & { spare: number }): number {
  let v = p.home.length * 60 - p.spare * 0.5;
  for (let i = 0; i < p.cols.length; i++) {
    const col = p.cols[i];
    if (!col.length) {
      v += 14;
      continue;
    }
    const d = p.down[i];
    v -= d * 7 + d * d * 0.5;
    for (let k = d + 1; k < col.length; k++) {
      const c = col[k];
      const u = col[k - 1];
      if (joins(c, u)) v += 3;
      else if (rank(c) + 1 === rank(u)) v -= 1;
      else v -= 5;
    }
  }
  return v;
}

export const done = (p: Pos) => !p.spare && p.cols.every((c) => !c.length);

/** Follows the `width` best lines until the next deal. Returns the best positions found. */
export function stage(
  front: Pos[],
  stock: number[],
  width: number,
  steps: number,
  seen: Set<string>,
  noise?: () => number,
): Pos[] {
  let layer = front;
  const ends: Pos[] = [];
  for (let k = 0; k < steps && layer.length; k++) {
    const next: Pos[] = [];
    for (const p of layer) {
      ends.push(p);
      for (const m of moves(p)) {
        const q = after(p, m, stock);
        if (done(q)) return [q];
        const key = keyOf(q);
        if (seen.has(key)) continue;
        seen.add(key);
        q.value = rate(q) + (noise ? noise() : 0);
        next.push(q);
      }
    }
    next.sort((a, b) => b.value - a.value);
    layer = next.slice(0, width);
  }
  return ends.concat(layer).sort((a, b) => b.value - a.value || a.depth - b.depth);
}

/** A winning line found by following several lines at once, deal by deal. */
export function solve(t: Layout, width: number, keep = 3, noise?: () => number): Step[] | null {
  const root = rootOf(t);
  root.value = rate(root);
  let front = [root];
  const seen = new Set<string>();
  for (;;) {
    const ends = stage(front, t.stock, width, 80, seen, noise);
    if (done(ends[0])) return pathTo(ends[0]);
    if (!front[0].spare) return null;
    front = ends.slice(0, keep).map((p) => {
      const q = after(p, DEAL, t.stock);
      q.value = rate(q);
      return q;
    });
    for (const q of front) if (done(q)) return pathTo(q);
  }
}

export function pathTo(p: Pos): Step[] {
  const path: Step[] = [];
  for (let q: Pos | null = p; q?.step; q = q.up) path.push(q.step);
  return path.reverse();
}

/** Moves that lead somewhere better before the next deal, or a deal. */
export function ahead(t: Layout): Step[] {
  const root = rootOf(t);
  root.value = rate(root);
  const best = stage([root], t.stock, 4, 8, new Set([keyOf(root)]))[0];
  if (best.first && (done(best) || best.value > root.value + 0.5)) return pathTo(best);
  return t.stock.length ? [DEAL] : [];
}
