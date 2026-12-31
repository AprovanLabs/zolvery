// Rules and solver for a 6 by 6 Killer Sudoku. A puzzle is written as one
// letter per cell, row by row, naming its group, then each group's total in
// the order the groups first appear: `aabbc...|7,3,11`.
import { grid, type Solutions, solutions, turnBoard } from 'zolvery';

export const SIZE = 6;
export const CELLS = SIZE * SIZE;
export const MOST_IN_CAGE = 4;
export const shape = grid(SIZE);

export interface Cage {
  cells: number[];
  total: number;
}

export interface Puzzle {
  cages: Cage[];
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ';

export const boxOf = (i: number) => Math.floor(i / 12) * 2 + Math.floor((i % 6) / 3);

export const peers = (a: number, b: number) =>
  a % 6 === b % 6 || Math.floor(a / 6) === Math.floor(b / 6) || boxOf(a) === boxOf(b);

export function spell({ cages }: Puzzle): string {
  const order = cages
    .map((c) => ({ total: c.total, cells: c.cells.slice().sort((a, b) => a - b) }))
    .sort((a, b) => a.cells[0] - b.cells[0]);
  const at = Array<string>(CELLS).fill('');
  order.forEach((c, k) => {
    for (const i of c.cells) at[i] = LETTERS[k];
  });
  return `${at.join('')}|${order.map((c) => c.total).join(',')}`;
}

/** The lowest and highest totals `n` different numbers make. */
export const least = (n: number) => (n * (n + 1)) / 2;
export const most = (n: number) => n * SIZE - least(n - 1);

export function read(text: string): Puzzle {
  const bad = new Error(
    'A puzzle is 36 letters naming groups of up to four cells, then a total per group, like aabb...|7,3',
  );
  const m = /^([a-zA-J]{36})\|(\d{1,2}(?:,\d{1,2})*)$/.exec(text);
  if (!m) throw bad;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < CELLS; i++) {
    const g = groups.get(m[1][i]);
    if (g) g.push(i);
    else groups.set(m[1][i], [i]);
  }
  const totals = m[2].split(',').map(Number);
  if (totals.length !== groups.size) throw bad;
  const cages = [...groups.values()].map((cells, k): Cage => {
    const total = totals[k];
    const n = cells.length;
    if (n > MOST_IN_CAGE || total < least(n) || total > most(n)) throw bad;
    const seen = [cells[0]];
    for (let j = 0; j < seen.length; j++)
      for (const o of shape.neighbors(seen[j]))
        if (cells.includes(o) && !seen.includes(o)) seen.push(o);
    if (seen.length !== n) throw bad;
    return { cells, total };
  });
  return { cages };
}

/** Mirrors a puzzle. Turning it a quarter would tip its boxes over. */
export function turn(text: string, way: number): string {
  const p = read(text);
  const to: number[] = [];
  turnBoard(shape.cells, SIZE, SIZE, way % 4).forEach((from, i) => {
    to[from] = i;
  });
  return spell({ cages: p.cages.map((c) => ({ ...c, cells: c.cells.map((i) => to[i]) })) });
}

/** The group each cell belongs to. */
export function regions({ cages }: Puzzle): number[] {
  const out = Array<number>(CELLS).fill(0);
  cages.forEach((c, k) => {
    for (const i of c.cells) out[i] = k;
  });
  return out;
}

/** Single cells show their number from the start. */
export function given({ cages }: Puzzle): number[] {
  const out = Array<number>(CELLS).fill(0);
  for (const c of cages) if (c.cells.length === 1) out[c.cells[0]] = c.total;
  return out;
}

// A cell holds 0, a number, or notes: NOTES plus one bit per pencilled number.
export const NOTES = 7;
export const MOST_VALUE = NOTES + 63;
export const digitOf = (v: number) => (v <= SIZE ? v : 0);
export const notesOf = (v: number) => (v > NOTES ? v - NOTES : 0);
export const bit = (d: number) => 1 << (d - 1);
export const noted = (mask: number) => (mask ? NOTES + mask : 0);

export function write(cells: number[], i: number, v: number) {
  cells[i] = v === NOTES ? 0 : v;
}

/** Cells that repeat a number or sit in a group that can't reach its total. */
export function clashes(p: Puzzle, values: readonly number[]): Set<number> {
  const cells = values.map(digitOf);
  const out = new Set<number>();
  for (const c of p.cages) {
    let sum = 0;
    let gaps = 0;
    let used = 0;
    let twice = false;
    for (const i of c.cells) {
      const d = cells[i];
      if (!d) {
        gaps++;
        continue;
      }
      if (used & bit(d)) twice = true;
      used |= bit(d);
      sum += d;
    }
    const off = gaps ? sum + least(gaps) > c.total || sum + most(gaps) < c.total : sum !== c.total;
    if (twice || off) for (const i of c.cells) if (cells[i]) out.add(i);
  }
  for (let a = 0; a < CELLS; a++) {
    if (!cells[a]) continue;
    for (let b = a + 1; b < CELLS; b++) if (cells[a] === cells[b] && peers(a, b)) out.add(a).add(b);
  }
  return out;
}

// Solving. Candidates are bits 1 to 6. A group's ways pack three bits per cell.

const ALL = 0b1111110;
const COUNT = [0];
for (let m = 1; m < 128; m++) COUNT.push(COUNT[m >> 1] + (m & 1));

const HOUSES: number[][] = [];
for (let r = 0; r < SIZE; r++) {
  HOUSES.push(shape.cells.filter((i) => shape.row(i) === r));
  HOUSES.push(shape.cells.filter((i) => shape.col(i) === r));
  HOUSES.push(shape.cells.filter((i) => boxOf(i) === r));
}

function ways({ cells, total }: Cage): number[] {
  const out: number[] = [];
  const k = cells.length;
  const go = (j: number, left: number, used: number, code: number) => {
    if (j === k) {
      if (!left) out.push(code);
      return;
    }
    const rest = k - j - 1;
    for (let d = Math.max(1, left - most(rest)); d <= SIZE; d++) {
      if (d + least(rest) > left) break;
      if (used & (1 << d)) continue;
      go(j + 1, left - d, used | (1 << d), code | (d << (3 * j)));
    }
  };
  go(0, total, 0, 0);
  return out;
}

export interface Position {
  can: number[];
  ways: number[][];
}

export interface Deducer {
  start(): Position;
  copy(s: Position): Position;
  /** Narrows candidates. `deep` adds pairs and numbers a group keeps to one house. */
  settle(s: Position, deep: boolean): boolean;
}

export function deducer(p: Puzzle): Deducer {
  const lists = p.cages.map(ways);
  const within = p.cages.map((c) => HOUSES.filter((h) => c.cells.every((i) => h.includes(i))));
  return {
    start: () => ({ can: Array<number>(CELLS).fill(ALL), ways: lists.slice() }),
    copy: (s) => ({ can: s.can.slice(), ways: s.ways.slice() }),
    settle({ can, ways }, deep) {
      let changed = true;
      const cut = (i: number, m: number) => {
        const next = can[i] & m;
        if (next !== can[i]) {
          can[i] = next;
          changed = true;
        }
      };
      while (changed) {
        changed = false;
        for (let g = 0; g < lists.length; g++) {
          const cells = p.cages[g].cells;
          const k = cells.length;
          const list = ways[g];
          const seen = [0, 0, 0, 0];
          let common = ALL;
          const kept: number[] = [];
          for (let w = 0; w < list.length; w++) {
            const code = list[w];
            let j = 0;
            for (; j < k; j++) if (!(can[cells[j]] & (1 << ((code >> (3 * j)) & 7)))) break;
            if (j < k) continue;
            kept.push(code);
            let used = 0;
            for (j = 0; j < k; j++) {
              const b = 1 << ((code >> (3 * j)) & 7);
              seen[j] |= b;
              used |= b;
            }
            common &= used;
          }
          if (!kept.length) return false;
          if (kept.length < list.length) ways[g] = kept;
          for (let j = 0; j < k; j++) cut(cells[j], seen[j]);
          if (deep && common && k > 1)
            for (const h of within[g]) for (const i of h) if (!cells.includes(i)) cut(i, ~common);
        }
        for (const h of HOUSES) {
          let once = 0;
          let twice = 0;
          for (let a = 0; a < SIZE; a++) {
            const m = can[h[a]];
            if (!m) return false;
            twice |= once & m;
            once |= m;
            if (COUNT[m] === 1) {
              for (let b = 0; b < SIZE; b++) if (b !== a) cut(h[b], ~m);
            } else if (deep && COUNT[m] === 2) {
              for (let b = a + 1; b < SIZE; b++) {
                if (can[h[b]] !== m) continue;
                for (let c = 0; c < SIZE; c++) if (c !== a && c !== b) cut(h[c], ~m);
              }
            }
          }
          if (once !== ALL) return false;
          const lone = once & ~twice;
          if (lone) for (const i of h) if (can[i] & lone) cut(i, lone);
        }
      }
      return true;
    },
  };
}

export const open = (s: Position) => s.can.filter((m) => COUNT[m] > 1).length;
const digit = (m: number) => 31 - Math.clz32(m);

export function search(p: Puzzle, limit = 2, nodes = 60): Solutions<number[]> {
  const d = deducer(p);
  const stack = [d.start()];
  return solutions<number[], [number, number]>(
    {
      choices() {
        const s = stack[stack.length - 1];
        if (!d.settle(s, true)) return [];
        let pick = -1;
        for (let i = 0; i < CELLS; i++) {
          const c = COUNT[s.can[i]];
          if (c > 1 && (pick < 0 || c < COUNT[s.can[pick]])) pick = i;
        }
        if (pick < 0) return null;
        const out: [number, number][] = [];
        for (let v = 1; v <= SIZE; v++) if (s.can[pick] & (1 << v)) out.push([pick, 1 << v]);
        return out;
      },
      play([i, b]) {
        const s = d.copy(stack[stack.length - 1]);
        s.can[i] = b;
        stack.push(s);
      },
      undo: () => void stack.pop(),
      answer: () => stack[stack.length - 1].can.map(digit),
    },
    limit,
    nodes,
  );
}

/** The cell a hint fills: the last gap in a group, or one that plain steps settle. */
export function next(s: Puzzle & { cells: number[] }): number {
  for (const c of s.cages) {
    const gaps = c.cells.filter((i) => !s.cells[i]);
    if (gaps.length === 1) return gaps[0];
  }
  const d = deducer(s);
  const pos = d.start();
  s.cells.forEach((v, i) => {
    if (v) pos.can[i] = 1 << v;
  });
  return d.settle(pos, false) ? pos.can.findIndex((m, j) => COUNT[m] === 1 && !s.cells[j]) : -1;
}
