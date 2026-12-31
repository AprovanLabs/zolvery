// Rules and solver for Math Crossword. A puzzle lists its equations, each
// after the row and column of its first number and `>` for across or `v` for
// down. A `?` hides a number: `00>12+?5=17 02v?5*3=?15`.
import { type Solutions, solutions } from 'zolvery';

export type Op = '+' | '-' | '*' | '/';
export const SIGN: Record<Op, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };
export const SAYS: Record<Op, string> = {
  '+': 'plus',
  '-': 'minus',
  '*': 'times',
  '/': 'divided by',
};
export const TOP = 99;

export interface Sum {
  /** Three places: left, right, and result. */
  at: [number, number, number];
  op: Op;
  down: boolean;
}

/** Numbers sit on a lattice `rows` by `cols`. */
export interface Puzzle {
  rows: number;
  cols: number;
  sums: Sum[];
  /** Numbers shown from the start, 0 elsewhere. */
  given: number[];
  /** The numbers to place, smallest first. */
  tiles: number[];
}

export function calc(a: number, op: Op, b: number): number {
  return op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b;
}

export const holds = (s: Sum, v: readonly number[]) =>
  calc(v[s.at[0]], s.op, v[s.at[1]]) === v[s.at[2]];

export function spell(p: Puzzle, answer: readonly number[]): string {
  return p.sums
    .map((s) => {
      const [a, b, c] = s.at.map((i) => (p.given[i] ? '' : '?') + answer[i]);
      return `${Math.floor(s.at[0] / p.cols)}${s.at[0] % p.cols}${s.down ? 'v' : '>'}${a}${s.op}${b}=${c}`;
    })
    .join(' ');
}

const ONE = /^([0-6])([0-6])([>v])(\??)([1-9]\d?)([-+*/])(\??)([1-9]\d?)=(\??)([1-9]\d?)$/;

export function parse(text: string): { puzzle: Puzzle; answer: number[] } {
  const bad = new Error(
    'A puzzle lists equations, hiding numbers with ?, like 00>12+?5=17 02v?5*3=?15',
  );
  const parts = text.split(' ').map((t) => ONE.exec(t));
  if (parts.length > 30 || parts.some((m) => !m)) throw bad;
  const list = parts.map((m) => ({
    r: Number(m![1]),
    c: Number(m![2]),
    down: m![3] === 'v',
    op: m![6] as Op,
    v: [Number(m![5]), Number(m![8]), Number(m![10])],
    hide: [!!m![4], !!m![7], !!m![9]],
  }));
  const rows = Math.max(...list.map((e) => e.r + (e.down ? 3 : 1)));
  const cols = Math.max(...list.map((e) => e.c + (e.down ? 1 : 3)));
  if (rows > 7 || cols > 7) throw bad;
  const answer = Array<number>(rows * cols).fill(0);
  const given = answer.slice();
  const signs = new Set<string>();
  const sums = list.map((e): Sum => {
    const i = e.r * cols + e.c;
    const step = e.down ? cols : 1;
    const at: Sum['at'] = [i, i + step, i + 2 * step];
    at.forEach((j, k) => {
      const shown = e.hide[k] ? 0 : e.v[k];
      if (answer[j] && (answer[j] !== e.v[k] || given[j] !== shown)) throw bad;
      answer[j] = e.v[k];
      given[j] = shown;
    });
    for (const j of [at[0], at[1]]) {
      const key = `${j}${e.down}`;
      if (signs.has(key)) throw bad;
      signs.add(key);
    }
    const s = { at, op: e.op, down: e.down };
    if (!holds(s, answer)) throw bad;
    return s;
  });
  const tiles = answer.filter((v, i) => v && !given[i]).sort((a, b) => a - b);
  if (!tiles.length) throw bad;
  return { puzzle: { rows, cols, sums, given, tiles }, answer };
}

/** Swaps across and down. */
export function flip(text: string): string {
  const { puzzle: p, answer } = parse(text);
  const to = (i: number) => (i % p.cols) * p.rows + Math.floor(i / p.cols);
  const move = (v: number[]) => {
    const out = v.slice();
    v.forEach((x, i) => {
      out[to(i)] = x;
    });
    return out;
  };
  const sums = p.sums
    .map((s): Sum => ({ at: s.at.map(to) as Sum['at'], op: s.op, down: !s.down }))
    .sort((a, b) => a.at[0] - b.at[0] || Number(a.down) - Number(b.down));
  return spell({ ...p, rows: p.cols, cols: p.rows, sums, given: move(p.given) }, move(answer));
}

/** How many of each number are still to place. */
export function spare(p: Puzzle, cells: readonly number[]): Map<number, number> {
  const left = new Map<number, number>();
  for (const t of p.tiles) left.set(t, (left.get(t) ?? 0) + 1);
  cells.forEach((v, i) => {
    if (v && !p.given[i]) left.set(v, (left.get(v) ?? 0) - 1);
  });
  return left;
}

/** Places a number, taking it from elsewhere when none is spare. */
export function write(cells: number[], i: number, v: number, p: Puzzle) {
  if (p.given[i] || (v && !p.tiles.includes(v))) return;
  if (v && !p.sums.some((s) => s.at.includes(i))) return;
  cells[i] = 0;
  if (v && !spare(p, cells).get(v)) {
    const j = cells.findIndex((x, k) => x === v && !p.given[k]);
    cells[j] = 0;
  }
  cells[i] = v;
}

// Solving. Each hidden place keeps the numbers that could go there.

export interface Deducer {
  places: number[];
  start(): number[][];
  /** Drops numbers that fit no equation. `deep` also claims a number only one place can take. */
  settle(can: number[][], deep: boolean): boolean;
}

export function deducer(p: Puzzle): Deducer {
  const places = p.given.flatMap((g, i) => (!g && p.sums.some((s) => s.at.includes(i)) ? [i] : []));
  const kinds = [...new Set(p.tiles)];
  const have = new Map<number, number>();
  for (const t of p.tiles) have.set(t, (have.get(t) ?? 0) + 1);
  // Every way each equation can come true.
  const ways = p.sums.map((s) => {
    const [A, B, C] = s.at.map((i) => (p.given[i] ? [p.given[i]] : kinds));
    const out: number[][] = [];
    const hidden = s.at.map((i) => !p.given[i]);
    for (const a of A)
      for (const b of B) {
        const c = calc(a, s.op, b);
        if (!C.includes(c)) continue;
        const w = [a, b, c];
        let ok = true;
        for (let k = 0; k < 3; k++) {
          if (!hidden[k]) continue;
          let n = 0;
          for (let q = 0; q < 3; q++) if (hidden[q] && w[q] === w[k]) n++;
          if (n > have.get(w[k])!) ok = false;
        }
        if (ok) out.push(w);
      }
    return out;
  });

  return {
    places,
    start: () => p.given.map((g, i) => (g ? [g] : places.includes(i) ? kinds : [])),
    settle(can, deep) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let k = 0; k < ways.length; k++) {
          const [x, y, z] = p.sums[k].at;
          const A: number[] = [];
          const B: number[] = [];
          const C: number[] = [];
          for (const w of ways[k]) {
            if (!can[x].includes(w[0]) || !can[y].includes(w[1]) || !can[z].includes(w[2]))
              continue;
            if (!A.includes(w[0])) A.push(w[0]);
            if (!B.includes(w[1])) B.push(w[1]);
            if (!C.includes(w[2])) C.push(w[2]);
          }
          if (!A.length) return false;
          [A, B, C].forEach((list, q) => {
            const i = p.sums[k].at[q];
            if (list.length < can[i].length) {
              can[i] = list;
              changed = true;
            }
          });
        }
        for (const t of kinds) {
          const n = have.get(t)!;
          const sure = places.filter((i) => can[i].length === 1 && can[i][0] === t);
          const maybe = places.filter((i) => can[i].length > 1 && can[i].includes(t));
          if (sure.length > n || sure.length + maybe.length < n) return false;
          if (!maybe.length) continue;
          if (sure.length === n) {
            for (const i of maybe) can[i] = can[i].filter((v) => v !== t);
            changed = true;
          } else if (deep && sure.length + maybe.length === n) {
            for (const i of maybe) can[i] = [t];
            changed = true;
          }
        }
      }
      return true;
    },
  };
}

export const open = (can: number[][]) => can.filter((l) => l.length > 1).length;

export function search(p: Puzzle, limit = 2, most = 60): Solutions<number[]> {
  const d = deducer(p);
  const stack = [d.start()];
  return solutions<number[], [number, number]>(
    {
      choices() {
        const can = stack[stack.length - 1];
        if (!d.settle(can, true)) return [];
        let pick = -1;
        for (const i of d.places)
          if (can[i].length > 1 && (pick < 0 || can[i].length < can[pick].length)) pick = i;
        return pick < 0 ? null : can[pick].map((v): [number, number] => [pick, v]);
      },
      play([i, v]) {
        const can = stack[stack.length - 1].slice();
        can[i] = [v];
        stack.push(can);
      },
      undo: () => void stack.pop(),
      answer: () => stack[stack.length - 1].map((l) => l[0] ?? 0),
    },
    limit,
    most,
  );
}

/** The place a hint fills: the last gap in an equation. */
export function next(s: Puzzle & { cells: number[] }): number {
  for (const sum of s.sums) {
    const gaps = sum.at.filter((i) => !s.cells[i]);
    if (gaps.length === 1) return gaps[0];
  }
  return -1;
}
