// Looks ahead in a FreeCell deal, for hints and for checking deals.
import {
  built,
  CELL,
  cardAt,
  fits,
  goesHome,
  HOME,
  rank,
  reach,
  runOf,
  type Step,
  safe,
  suit,
  type Table,
  top,
} from './rules';

export interface Pos extends Table {
  up: Pos | null;
  step: Step | null;
  /** The first move on the way here. */
  first: Step | null;
  depth: number;
  score: number;
}

export const rootOf = (t: Table): Pos => ({
  cols: t.cols,
  cells: t.cells,
  home: t.home,
  up: null,
  step: null,
  first: null,
  depth: 0,
  score: 0,
});

export const keyOf = (p: Table) =>
  `${p.home.join(',')}|${p.cells
    .slice()
    .sort((a, b) => a - b)
    .join(',')}|${p.cols
    .map((c) => c.join(','))
    .sort()
    .join('/')}`;

function child(p: Pos, step: Step): Pos {
  const [from, to, n] = step;
  const q: Pos = {
    cols: p.cols.slice(),
    cells: p.cells.slice(),
    home: p.home.slice(),
    up: p.up,
    step: p.step,
    first: p.first,
    depth: p.depth,
    score: 0,
  };
  let cards: number[];
  if (from < CELL) {
    const col = p.cols[from];
    cards = col.slice(col.length - n);
    q.cols[from] = col.slice(0, col.length - n);
  } else {
    cards = [q.cells[from - CELL]];
    q.cells[from - CELL] = -1;
  }
  if (to < CELL) q.cols[to] = p.cols[to].concat(cards);
  else if (to < HOME) q.cells[to - CELL] = cards[0];
  else q.home[to - HOME]++;
  return q;
}

/** The position after a move, with safe cards sent home as the rules do. */
export function after(p: Pos, step: Step): Pos {
  let q = child(p, step);
  q.up = p;
  q.step = step;
  q.first = p.first ?? step;
  q.depth = p.depth + 1;
  for (let again = true; again; ) {
    again = false;
    for (let i = 0; i < HOME; i++) {
      let c = cardAt(q, i);
      while (goesHome(q, c) && safe(q, c)) {
        q = child(q, [i, HOME + suit(c), 1]);
        again = true;
        c = cardAt(q, i);
      }
    }
  }
  return q;
}

export function moves(p: Table): Step[] {
  const out: Step[] = [];
  const empty = p.cols.findIndex((c) => !c.length);
  const cell = p.cells.indexOf(-1);
  for (let i = 0; i < HOME; i++) {
    const c = cardAt(p, i);
    if (c < 0) continue;
    if (goesHome(p, c)) out.push([i, HOME + suit(c), 1]);
    if (i >= CELL) {
      for (let j = 0; j < 8; j++)
        if (p.cols[j].length && fits(c, top(p.cols[j]))) out.push([i, j, 1]);
      if (empty >= 0) out.push([i, empty, 1]);
      continue;
    }
    const col = p.cols[i];
    const run = runOf(col);
    for (let j = 0; j < 8; j++) {
      if (j === i || !p.cols[j].length) continue;
      const u = top(p.cols[j]);
      const n = rank(u) - rank(c);
      if (n >= 1 && n <= run && fits(col[col.length - n], u) && n <= reach(p, j))
        out.push([i, j, n]);
    }
    if (empty >= 0) {
      const most = Math.min(run, reach(p, empty));
      if (most < col.length) out.push([i, empty, most]);
      if (most > 1) out.push([i, empty, 1]);
    }
    if (cell >= 0 && col.length > 1) out.push([i, CELL + cell, 1]);
  }
  return out;
}

/** How promising a position looks. */
export function rate(p: Table) {
  let s = built(p) * 8;
  for (const c of p.cells) if (c >= 0) s -= 7;
  for (const col of p.cols) {
    if (!col.length) {
      s += 12;
      continue;
    }
    // Cards lying on lower cards that are needed sooner.
    let low = 13;
    for (let i = 0; i < col.length; i++) {
      const r = rank(col[i]);
      if (r > low) s -= 3 + (13 - low) * 0.4;
      else low = r;
      if (i && fits(col[i], col[i - 1])) s += 1.5;
    }
  }
  return s;
}

class Heap {
  a: Pos[] = [];
  push(p: Pos) {
    const a = this.a;
    let i = a.push(p) - 1;
    while (i > 0) {
      const u = (i - 1) >> 1;
      if (a[u].score >= p.score) break;
      a[i] = a[u];
      i = u;
    }
    a[i] = p;
  }
  pop(): Pos {
    const a = this.a;
    const r = a[0];
    const last = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= a.length) break;
        if (k + 1 < a.length && a[k + 1].score > a[k].score) k++;
        if (a[k].score <= last.score) break;
        a[i] = a[k];
        i = k;
      }
      a[i] = last;
    }
    return r;
  }
}

/** Searches toward a win. Returns the won position, or the best one found. */
export function explore(t: Table, limit: number, avoid?: Set<string>) {
  const root = rootOf(t);
  const heap = new Heap();
  const seen = new Set([keyOf(root), ...(avoid ?? [])]);
  heap.push(root);
  let best = root;
  let high = -Infinity;
  let nodes = 0;
  while (nodes < limit && heap.a.length) {
    const p = heap.pop();
    nodes++;
    if (built(p) === 52) return { end: p, won: true, nodes };
    for (const m of moves(p)) {
      const q = after(p, m);
      const k = keyOf(q);
      if (seen.has(k)) continue;
      seen.add(k);
      const v = rate(q);
      q.score = v - q.depth * 0.6;
      if (v > high) [best, high] = [q, v];
      heap.push(q);
    }
  }
  return { end: best, won: false, nodes };
}

/** The moves that led to `p`. */
export function pathTo(p: Pos): Step[] {
  const path: Step[] = [];
  for (let q: Pos | null = p; q?.step; q = q.up) path.push(q.step);
  return path.reverse();
}

/** A quick choice for the computer player. */
export function quick(t: Table): Step | null {
  const root = rootOf(t);
  let best: Step | null = null;
  let high = -Infinity;
  for (const m of moves(root)) {
    const v = rate(after(root, m));
    if (v > high) [best, high] = [m, v];
  }
  return best;
}
