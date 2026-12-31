// Rules and solver for Kakuro. A puzzle is written as its solved grid, rows
// split by `/`, with `.` for each block: `..../.12./.34.`. The clues follow
// from the digits, and the player sees only the clues.
import { type Solutions, solutions } from 'zolvery';

export interface Run {
  /** The block holding the clue. */
  at: number;
  down: boolean;
  cells: number[];
  sum: number;
}

export interface Puzzle {
  rows: number;
  cols: number;
  runs: Run[];
}

export const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const COUNT = [0];
const SUM = [0];
const BY: number[][] = [];
for (let m = 1; m < 1024; m++) {
  COUNT.push(COUNT[m >> 1] + (m & 1));
  SUM.push(SUM[m & (m - 1)] + (31 - Math.clz32(m & -m)));
  if (m & 1 || COUNT[m] < 2) continue;
  const k = COUNT[m] * 50 + SUM[m];
  if (!BY[k]) BY[k] = [];
  BY[k].push(m);
}

/** The sets of `n` different digits that add up to `sum`, as bit masks. */
export const sets = (n: number, sum: number): number[] =>
  sum > 0 && sum < 50 ? (BY[n * 50 + sum] ?? []) : [];
export const digitsOf = (m: number) => DIGITS.filter((d) => m & (1 << d));

/** The runs of a grid whose open cells hold digits. */
export function runsOf(cols: number, cells: readonly number[]): Run[] | null {
  const runs: Run[] = [];
  for (const down of [false, true]) {
    const step = down ? cols : 1;
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i]) continue;
      const before = down ? i - cols : i % cols ? i - 1 : -1;
      if (before < 0) return null;
      if (cells[before]) continue;
      const run: Run = { at: before, down, cells: [], sum: 0 };
      for (let j = i; j < cells.length && cells[j] && (down || j % cols); j += step) {
        run.cells.push(j);
        run.sum += cells[j];
      }
      runs.push(run);
    }
  }
  return runs;
}

export function spell(rows: number, cols: number, cells: readonly number[]) {
  const out: string[] = [];
  for (let r = 0; r < rows; r++)
    out.push(
      cells
        .slice(r * cols, r * cols + cols)
        .map((v) => v || '.')
        .join(''),
    );
  return out.join('/');
}

export function parse(text: string): { puzzle: Puzzle; answer: number[] } {
  const bad = new Error('A puzzle is its solved grid, rows split by /, like ..../.12./.34.');
  if (!/^[.1-9]+(\/[.1-9]+)+$/.test(text)) throw bad;
  const lines = text.split('/');
  const rows = lines.length;
  const cols = lines[0].length;
  if (rows < 3 || cols < 3 || rows > 10 || cols > 10 || lines.some((l) => l.length !== cols))
    throw bad;
  const answer = lines
    .join('')
    .split('')
    .map((c) => (c === '.' ? 0 : Number(c)));
  const runs = runsOf(cols, answer);
  if (!runs?.length) throw bad;
  for (const r of runs) {
    if (r.cells.length < 2 || r.cells.length > 9) throw bad;
    if (new Set(r.cells.map((i) => answer[i])).size !== r.cells.length) throw bad;
  }
  return { puzzle: { rows, cols, runs }, answer };
}

/** Swaps rows and columns, which keeps every clue before its run. */
export function flip(text: string): string {
  const lines = text.split('/');
  return lines[0]
    .split('')
    .map((_, c) => lines.map((l) => l[c]).join(''))
    .join('/');
}

export function write(cells: number[], i: number, v: number, p: Puzzle) {
  if (p.runs.some((r) => !r.down && r.cells.includes(i))) cells[i] = v;
}

/** How a run stands: 'open', 'met', or 'off' when it can't come right. */
export function standing(r: Run, cells: readonly number[]): 'open' | 'met' | 'off' {
  let used = 0;
  let sum = 0;
  let n = 0;
  for (const i of r.cells) {
    const v = cells[i];
    if (!v) continue;
    if (used & (1 << v)) return 'off';
    used |= 1 << v;
    sum += v;
    n++;
  }
  if (n === r.cells.length) return sum === r.sum ? 'met' : 'off';
  if (!n) return 'open';
  return sets(r.cells.length, r.sum).some((m) => (m & used) === used) ? 'open' : 'off';
}

// Solving

/** Adds to `out` the digits of `mask` each slot can take. False when they don't fit. */
function supported(mask: number, slots: number[], can: number[], out: number[]): boolean {
  const k = slots.length;
  let any = false;
  const got = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const pick = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const go = (j: number, left: number) => {
    if (j === k) {
      any = true;
      for (let q = 0; q < k; q++) got[q] |= pick[q];
      return;
    }
    let m = can[slots[j]] & left;
    while (m) {
      const b = m & -m;
      m ^= b;
      pick[j] = b;
      go(j + 1, left ^ b);
    }
  };
  go(0, mask);
  if (any) for (let q = 0; q < k; q++) out[q] |= got[q];
  return any;
}

export interface Deducer {
  start(): number[];
  /** Narrows candidates. `deep` weighs which digits fit which cells of a run. */
  settle(can: number[], deep: boolean): boolean;
}

export function deducer(p: Puzzle): Deducer {
  const lists = p.runs.map((r) => sets(r.cells.length, r.sum));
  const first = Array<number>(p.rows * p.cols).fill(0);
  p.runs.forEach((r, k) => {
    let m = 0;
    for (const s of lists[k]) m |= s;
    for (const i of r.cells) first[i] = r.down ? first[i] & m : m;
  });
  return {
    start: () => first.slice(),
    settle(can, deep) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let k = 0; k < lists.length; k++) {
          const r = p.runs[k];
          let fixed = 0;
          let room = 0;
          const slots: number[] = [];
          for (const i of r.cells) {
            const m = can[i];
            if (!m) return false;
            room |= m;
            if (COUNT[m] === 1) {
              if (fixed & m) return false;
              fixed |= m;
            } else slots.push(i);
          }
          if (!slots.length) {
            if (SUM[fixed] !== r.sum) return false;
            continue;
          }
          const out = slots.map(() => 0);
          let union = 0;
          let any = false;
          for (const s of lists[k]) {
            if ((s & fixed) !== fixed || (s & room) !== s) continue;
            const rest = s & ~fixed;
            if (deep && slots.length <= 4) {
              if (supported(rest, slots, can, out)) any = true;
            } else {
              union |= rest;
              any = true;
            }
          }
          if (!any) return false;
          for (let q = 0; q < slots.length; q++) {
            const i = slots[q];
            const m = can[i] & (union || out[q]);
            if (!m) return false;
            if (m !== can[i]) {
              can[i] = m;
              changed = true;
            }
          }
        }
      }
      return true;
    },
  };
}

export const open = (can: number[]) => can.filter((m) => COUNT[m] > 1).length;

export function search(p: Puzzle, limit = 2, most = 40): Solutions<number[]> {
  const d = deducer(p);
  const stack = [d.start()];
  return solutions<number[], [number, number]>(
    {
      choices() {
        const can = stack[stack.length - 1];
        if (!d.settle(can, true)) return [];
        let pick = -1;
        for (let i = 0; i < can.length; i++) {
          const c = COUNT[can[i]];
          if (c > 1 && (pick < 0 || c < COUNT[can[pick]])) pick = i;
        }
        return pick < 0 ? null : digitsOf(can[pick]).map((v): [number, number] => [pick, 1 << v]);
      },
      play([i, b]) {
        const can = stack[stack.length - 1].slice();
        can[i] = b;
        stack.push(can);
      },
      undo: () => void stack.pop(),
      answer: () => stack[stack.length - 1].map((m) => (m ? 31 - Math.clz32(m) : 0)),
    },
    limit,
    most,
  );
}

/** The cell a hint fills: the last gap in a run, or one that plain steps settle. */
export function next(s: Puzzle & { cells: number[] }): number {
  for (const r of s.runs) {
    const gaps = r.cells.filter((i) => !s.cells[i]);
    if (gaps.length === 1) return gaps[0];
  }
  const d = deducer(s);
  const can = d.start().map((m, i) => (s.cells[i] ? 1 << s.cells[i] : m));
  return d.settle(can, false) ? can.findIndex((m, i) => COUNT[m] === 1 && !s.cells[i]) : -1;
}
