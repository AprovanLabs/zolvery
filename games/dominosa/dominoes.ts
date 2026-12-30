import { type Solutions, solutions, turnBoard } from 'zolvery';

export interface Table {
  /** The highest number in the set. */
  top: number;
  rows: number;
  cols: number;
  pips: number[];
}

export function spell({ rows, cols, pips }: Table): string {
  const out: string[] = [];
  for (let r = 0; r < rows; r++) out.push(pips.slice(r * cols, r * cols + cols).join(''));
  return out.join('/');
}

export const count = (top: number) => ((top + 1) * (top + 2)) / 2;
/** Numbers each domino of the set. */
export const kind = (top: number, a: number, b: number) =>
  a <= b ? b * (top + 1) + a : a * (top + 1) + b;

export function read(text: string): Table {
  const list = text.split('/');
  const rows = list.length;
  const top = rows - 1;
  const cols = top + 2;
  const bad = (): never => {
    throw new Error(
      'A puzzle is a full domino set up to 3, 4, 5, or 6 in rows split by /, one row fewer than columns',
    );
  };
  if (top < 3 || top > 6 || !list.every((r) => r.length === cols && /^[0-9]+$/.test(r))) bad();
  const pips = [...list.join('')].map(Number);
  const seen = Array<number>(top + 1).fill(0);
  for (const p of pips) {
    if (p > top) bad();
    seen[p]++;
  }
  if (seen.some((k) => k !== top + 2)) bad();
  return { top, rows, cols, pips };
}

export function vary(text: string, way: number, order: number[]): string {
  const t = read(text);
  return spell({ ...t, pips: turnBoard(t.pips, t.rows, t.cols, way).map((p) => order[p]) });
}

// A cell's value points at its partner: 1 up, 2 right, 3 down, 4 left.
const STEP = [
  [0, 0],
  [-1, 0],
  [0, 1],
  [1, 0],
  [0, -1],
];
const back = (d: number) => ((d + 1) % 4) + 1;

export function toward({ rows, cols }: Table, i: number, d: number): number {
  const r = Math.floor(i / cols) + STEP[d][0];
  const c = (i % cols) + STEP[d][1];
  return r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : -1;
}

/** The direction from `a` to its neighbor `b`, or 0. */
export function facing(t: Table, a: number, b: number): number {
  for (let d = 1; d <= 4; d++) if (toward(t, a, d) === b) return d;
  return 0;
}

function lift(t: Table, cells: number[], i: number) {
  if (!cells[i]) return;
  cells[toward(t, i, cells[i])] = 0;
  cells[i] = 0;
}

/** Lays or lifts a whole domino. Dominoes in the way are lifted. */
export function write(cells: number[], i: number, d: number, t: Table) {
  const j = d ? toward(t, i, d) : -1;
  if (d && j < 0) return;
  lift(t, cells, i);
  if (!d) return;
  lift(t, cells, j);
  cells[i] = d;
  cells[j] = back(d);
}

export function find(t: Table, limit = 2, nodes = 1500): Solutions<number[]> {
  const { top, rows, cols, pips } = t;
  const size = rows * cols;
  const cells = Array<number>(size).fill(0);
  const used = new Uint8Array((top + 1) * (top + 1));
  // Each place a domino could lie: its first cell, direction, second cell, and kind.
  const A: number[] = [];
  const D: number[] = [];
  const B: number[] = [];
  const K: number[] = [];
  const near: number[][] = Array.from({ length: size }, () => []);
  const kinds: number[][] = [];
  for (let i = 0; i < size; i++) {
    for (let d = 2; d <= 3; d++) {
      const j = toward(t, i, d);
      if (j < 0) continue;
      const e = A.length;
      const k = kind(top, pips[i], pips[j]);
      A.push(i);
      D.push(d);
      B.push(j);
      K.push(k);
      near[i].push(e);
      near[j].push(e);
      if (!kinds[k]) kinds[k] = [];
      kinds[k].push(e);
    }
  }
  const all = kinds.filter(Boolean);
  if (all.length < count(top)) return { found: 0, list: [], cut: false };
  let laid = 0;
  let best: number[] = [];
  let fewest = 0;
  // Notes the list with the fewest open places. False at a dead end.
  const look = (list: number[]) => {
    let n = 0;
    for (let m = 0; m < list.length; m++) {
      const e = list[m];
      if (!cells[A[e]] && !cells[B[e]] && !used[K[e]] && ++n >= fewest) return true;
    }
    fewest = n;
    best = list;
    return n > 0;
  };
  return solutions<number[], number>(
    {
      choices() {
        if (laid * 2 === size) return null;
        fewest = 99;
        for (let i = 0; i < size && fewest > 1; i++) if (!cells[i] && !look(near[i])) return [];
        for (let k = 0; k < all.length && fewest > 1; k++) {
          if (!used[K[all[k][0]]] && !look(all[k])) return [];
        }
        return best.filter((e) => !cells[A[e]] && !cells[B[e]] && !used[K[e]]);
      },
      play(e) {
        cells[A[e]] = D[e];
        cells[B[e]] = back(D[e]);
        used[K[e]] = 1;
        laid++;
      },
      undo(e) {
        cells[A[e]] = cells[B[e]] = 0;
        used[K[e]] = 0;
        laid--;
      },
      answer: () => cells.slice(),
    },
    limit,
    nodes,
  );
}

/** How many times each domino lies on the board. */
export function tally(t: Table, cells: readonly number[]): Map<number, number> {
  const out = new Map<number, number>();
  cells.forEach((d, i) => {
    if (d !== 2 && d !== 3) return;
    const k = kind(t.top, t.pips[i], t.pips[toward(t, i, d)]);
    out.set(k, (out.get(k) ?? 0) + 1);
  });
  return out;
}

/** A free cell shut in on every side, or -1. */
export function stranded(t: Table, cells: readonly number[]): number {
  return cells.findIndex(
    (d, i) =>
      !d &&
      [1, 2, 3, 4].every((e) => {
        const j = toward(t, i, e);
        return j < 0 || cells[j] !== 0;
      }),
  );
}

/** The unsolved domino with the fewest other places it could go. */
export function easiest(s: Table & { cells: number[]; solution: number[] }): number {
  const spots = new Map<number, number>();
  const of = (i: number, d: number) => kind(s.top, s.pips[i], s.pips[toward(s, i, d)]);
  s.cells.forEach((v, i) => {
    if (v) return;
    for (const d of [2, 3]) {
      const j = toward(s, i, d);
      if (j >= 0 && !s.cells[j]) spots.set(of(i, d), (spots.get(of(i, d)) ?? 0) + 1);
    }
  });
  let best = -1;
  let fewest = Infinity;
  s.solution.forEach((d, i) => {
    if (s.cells[i] === d) return;
    const k = spots.get(of(i, d)) ?? 0;
    if (k < fewest) {
      fewest = k;
      best = i;
    }
  });
  return best;
}
