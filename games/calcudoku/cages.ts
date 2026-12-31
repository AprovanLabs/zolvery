// Rules and solver for Calcudoku. A puzzle is written as one letter per cell,
// row by row, naming its group, then each group's target in the order the
// groups first appear: `aabca...|3+,2-,12*,4`.
import { type Solutions, solutions, turnBoard } from 'zolvery';

export type Op = '+' | '-' | '*' | '/' | '';

export interface Cage {
  cells: number[];
  target: number;
  op: Op;
}

export interface Puzzle {
  size: number;
  cages: Cage[];
}

export const SIGN: Record<Op, string> = { '+': '+', '-': '−', '*': '×', '/': '÷', '': '' };
export const MOST_IN_CAGE = 4;

export const clue = (c: Cage) => `${c.target}${SIGN[c.op]}`;

/** What a group asks for, in words. */
export function asks({ cells, target, op }: Cage): string {
  const n = ['', '', 'two', 'three', 'four'][cells.length];
  if (op === '+') return `These ${n} add up to ${target}.`;
  if (op === '*') return `These ${n} multiply to ${target}.`;
  if (op === '-') return `These two differ by ${target}.`;
  if (op === '/') return `One of these divided by the other is ${target}.`;
  return `This cell is ${target}.`;
}

/** The value a group's numbers make. */
export function made(op: Op, v: readonly number[]): number {
  if (op === '+') return v.reduce((a, b) => a + b, 0);
  if (op === '*') return v.reduce((a, b) => a * b, 1);
  if (op === '') return v[0];
  const hi = Math.max(v[0], v[1]);
  const lo = Math.min(v[0], v[1]);
  return op === '-' ? hi - lo : hi / lo;
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ';

export function spell({ size, cages }: Puzzle): string {
  const order = cages
    .map((c) => ({ ...c, cells: c.cells.slice().sort((a, b) => a - b) }))
    .sort((a, b) => a.cells[0] - b.cells[0]);
  const at = Array<string>(size * size).fill('');
  order.forEach((c, k) => {
    for (const i of c.cells) at[i] = LETTERS[k];
  });
  return `${at.join('')}|${order.map((c) => `${c.target}${c.op}`).join(',')}`;
}

export function read(text: string): Puzzle {
  const bad = new Error(
    'A puzzle is one letter per cell, then a target per group, like aabb...|3+,2-,12*,4',
  );
  const m = /^([a-zA-J]+)\|(\d{1,4}[-+*/]?(?:,\d{1,4}[-+*/]?)*)$/.exec(text);
  if (!m) throw bad;
  const size = Math.round(Math.sqrt(m[1].length));
  if (size * size !== m[1].length || size < 3 || size > 6) throw bad;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < m[1].length; i++) {
    const g = groups.get(m[1][i]);
    if (g) g.push(i);
    else groups.set(m[1][i], [i]);
  }
  const clues = m[2].split(',');
  if (clues.length !== groups.size) throw bad;
  const cages = [...groups.values()].map((cells, k): Cage => {
    const target = Number.parseInt(clues[k], 10);
    const op = clues[k].replace(/\d+/, '') as Op;
    const n = cells.length;
    if (n > MOST_IN_CAGE || !target) throw bad;
    if ((n === 1) !== (op === '')) throw bad;
    if ((op === '-' || op === '/') && n !== 2) throw bad;
    if (op === '' && target > size) throw bad;
    // Groups hold together.
    const seen = [cells[0]];
    for (let j = 0; j < seen.length; j++) {
      const i = seen[j];
      for (const o of cells) {
        const near =
          Math.abs(o - i) === size ||
          (Math.abs(o - i) === 1 && Math.floor(o / size) === Math.floor(i / size));
        if (near && !seen.includes(o)) seen.push(o);
      }
    }
    if (seen.length !== n) throw bad;
    return { cells, target, op };
  });
  return { size, cages };
}

export function turn(text: string, way: number): string {
  const p = read(text);
  const ids = Array.from({ length: p.size * p.size }, (_, i) => i);
  const to: number[] = [];
  turnBoard(ids, p.size, p.size, way).forEach((from, i) => {
    to[from] = i;
  });
  return spell({
    size: p.size,
    cages: p.cages.map((c) => ({ ...c, cells: c.cells.map((i) => to[i]) })),
  });
}

/** The group each cell belongs to. */
export function regions({ size, cages }: Puzzle): number[] {
  const out = Array<number>(size * size).fill(0);
  cages.forEach((c, k) => {
    for (const i of c.cells) out[i] = k;
  });
  return out;
}

export function write(cells: number[], i: number, v: number, p: Puzzle) {
  if (v <= p.size) cells[i] = v;
}

/** Single cells show their number from the start. */
export function given({ size, cages }: Puzzle): number[] {
  const out = Array<number>(size * size).fill(0);
  for (const c of cages) if (!c.op) out[c.cells[0]] = c.target;
  return out;
}

const shares = (n: number, a: number, b: number) =>
  a % n === b % n || Math.floor(a / n) === Math.floor(b / n);

/** Cells that repeat a number in a line or sit in a finished group that misses its target. */
export function clashes(p: Puzzle, cells: readonly number[]): Set<number> {
  const out = new Set<number>();
  for (let a = 0; a < cells.length; a++) {
    if (!cells[a]) continue;
    for (let b = a + 1; b < cells.length; b++) {
      if (cells[a] === cells[b] && shares(p.size, a, b)) out.add(a).add(b);
    }
  }
  for (const c of p.cages) {
    const v = c.cells.map((i) => cells[i]);
    if (v.every(Boolean) && made(c.op, v) !== c.target) for (const i of c.cells) out.add(i);
  }
  return out;
}

// Solving. Each group's ways are packed three bits per cell.

const COUNT = [0];
for (let m = 1; m < 128; m++) COUNT.push(COUNT[m >> 1] + (m & 1));

/** Every way to fill a group, or null when there are too many to weigh. */
function ways(n: number, { cells, target, op }: Cage): number[] | null {
  const out: number[] = [];
  const k = cells.length;
  const v: number[] = [];
  const go = (j: number, sum: number, code: number) => {
    if (out.length > 600) return;
    if (j === k) {
      if (made(op, v) === target) out.push(code);
      return;
    }
    for (let d = 1; d <= n; d++) {
      let ok = true;
      for (let q = 0; q < j; q++) if (v[q] === d && shares(n, cells[q], cells[j])) ok = false;
      if (!ok) continue;
      const next = op === '+' ? sum + d : op === '*' ? sum * d : d;
      if (op === '+' && next + (k - j - 1) > target) break;
      if (op === '*' && target % next !== 0) continue;
      if (op === '' && d !== target) continue;
      v[j] = d;
      go(j + 1, next, code | (d << (3 * j)));
    }
  };
  go(0, op === '*' ? 1 : 0, 0);
  return out.length > 600 ? null : out;
}

export interface Position {
  /** Candidates per cell, bit d for the number d. */
  can: number[];
  ways: number[][];
}

export interface Deducer {
  start(): Position;
  copy(s: Position): Position;
  /** Narrows candidates. `deep` adds pairs and numbers a group keeps to one line. */
  settle(s: Position, deep: boolean): boolean;
}

export function deducer(p: Puzzle): Deducer | null {
  const n = p.size;
  const all = ((1 << n) - 1) << 1;
  const lists: number[][] = [];
  for (const c of p.cages) {
    const w = ways(n, c);
    if (!w) return null;
    lists.push(w);
  }
  const lines: number[][] = [];
  for (let r = 0; r < n; r++) {
    lines.push(Array.from({ length: n }, (_, c) => r * n + c));
    lines.push(Array.from({ length: n }, (_, c) => c * n + r));
  }
  // For each group, the lines that hold all its cells.
  const within = p.cages.map((c) => lines.filter((l) => c.cells.every((i) => l.includes(i))));

  return {
    start: () => ({ can: Array<number>(n * n).fill(all), ways: lists.slice() }),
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
          const seen = [0, 0, 0, 0];
          let common = all;
          const kept: number[] = [];
          const list = ways[g];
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
          if (deep && common && k > 1) {
            for (const l of within[g]) for (const i of l) if (!cells.includes(i)) cut(i, ~common);
          }
        }
        for (const l of lines) {
          let once = 0;
          let twice = 0;
          for (let a = 0; a < n; a++) {
            const i = l[a];
            const m = can[i];
            if (!m) return false;
            twice |= once & m;
            once |= m;
            if (COUNT[m] === 1) {
              for (let b = 0; b < n; b++) if (b !== a) cut(l[b], ~m);
            } else if (deep && COUNT[m] === 2) {
              for (let b = a + 1; b < n; b++) {
                if (can[l[b]] !== m) continue;
                for (let c = 0; c < n; c++) if (c !== a && c !== b) cut(l[c], ~m);
              }
            }
          }
          if (once !== all) return false;
          const lone = once & ~twice;
          if (lone) {
            for (const i of l) if (can[i] & lone) cut(i, lone);
          }
        }
      }
      return true;
    },
  };
}

export const open = (s: Position) => s.can.filter((m) => COUNT[m] > 1).length;
const digit = (m: number) => 31 - Math.clz32(m);

export function search(p: Puzzle, limit = 2, most = 60): Solutions<number[]> {
  const d = deducer(p);
  if (!d) return { found: 0, list: [], cut: true };
  const stack = [d.start()];
  return solutions<number[], [number, number]>(
    {
      choices() {
        const s = stack[stack.length - 1];
        if (!d.settle(s, true)) return [];
        let pick = -1;
        for (let i = 0; i < s.can.length; i++) {
          const c = COUNT[s.can[i]];
          if (c > 1 && (pick < 0 || c < COUNT[s.can[pick]])) pick = i;
        }
        if (pick < 0) return null;
        const out: [number, number][] = [];
        for (let v = 1; v <= p.size; v++) if (s.can[pick] & (1 << v)) out.push([pick, 1 << v]);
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
    most,
  );
}

/** The cell a hint fills: the last gap in a group, or one that plain steps settle. */
export function next(s: Puzzle & { cells: number[]; solution: number[] }): number {
  for (const c of s.cages) {
    const gaps = c.cells.filter((i) => !s.cells[i]);
    if (gaps.length === 1) return gaps[0];
  }
  const d = deducer(s);
  if (!d) return -1;
  const pos = d.start();
  s.cells.forEach((v, i) => {
    if (v) pos.can[i] = 1 << v;
  });
  return d.settle(pos, false) ? pos.can.findIndex((m, j) => COUNT[m] === 1 && !s.cells[j]) : -1;
}
