// Rules and solver for Twins and Tens. A puzzle is its rows of digits split
// by `/`, then `=` and one way to clear it, two characters per pair:
// `3471/2589/...=ab...`.
import { budget } from 'zolvery';

export interface Puzzle {
  rows: number;
  cols: number;
  nums: number[];
}

/** Two cells cleared together, the earlier one first. */
export type Pair = [number, number];

export const match = (a: number, b: number) => a > 0 && b > 0 && (a === b || a + b === 10);
export const pair = (a: number, b: number): Pair => (a < b ? [a, b] : [b, a]);

const DIRS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, -1],
  [-1, 1],
];

/** The first filled cell from `i` in each direction, looking across cleared cells. */
export function reach(p: Puzzle, board: ArrayLike<number>, i: number, dirs = 8): number[] {
  const out: number[] = [];
  const r0 = Math.floor(i / p.cols);
  const c0 = i % p.cols;
  for (let d = 0; d < dirs; d++) {
    const [dr, dc] = DIRS[d];
    let r = r0 + dr;
    let c = c0 + dc;
    while (r >= 0 && r < p.rows && c >= 0 && c < p.cols) {
      const j = r * p.cols + c;
      if (board[j]) {
        out.push(j);
        break;
      }
      r += dr;
      c += dc;
    }
  }
  return out;
}

export function moves(p: Puzzle, board: ArrayLike<number>): Pair[] {
  const out: Pair[] = [];
  for (let i = 0; i < board.length; i++) {
    if (!board[i]) continue;
    for (const j of reach(p, board, i, 4)) if (match(board[i], board[j])) out.push(pair(i, j));
  }
  return out;
}

export function after(p: Puzzle, steps: readonly Pair[]): number[] {
  const board = p.nums.slice();
  for (const [a, b] of steps) board[a] = board[b] = 0;
  return board;
}

export function why(p: Puzzle, board: readonly number[], a: number, b: number): string {
  if (a === b) return 'Pick two different numbers';
  if (!board[a] || !board[b]) return 'That number is cleared';
  if (!match(board[a], board[b])) return `${board[a]} and ${board[b]} don't match or add to 10`;
  if (!reach(p, board, a).includes(b)) return 'Those two need a clear straight line between them';
  return '';
}

export function problem(s: Puzzle & { steps: Pair[] }, step: Pair): string {
  const ok = (i: unknown) =>
    Number.isInteger(i) && (i as number) >= 0 && (i as number) < s.nums.length;
  if (!Array.isArray(step) || step.length !== 2 || !ok(step[0]) || !ok(step[1]))
    return 'Pick two numbers';
  return why(s, after(s, s.steps), step[0], step[1]);
}

export const done = (s: Puzzle & { steps: Pair[] }) => s.steps.length * 2 === s.nums.length;

/** Finds a way to clear what is left, or null. */
export function search(p: Puzzle, from: readonly number[] = p.nums, nodes = 400): Pair[] | null {
  const board = from.slice();
  const work = budget(nodes);
  const dead = new Set<string>();
  const path: Pair[] = [];
  let left = board.filter(Boolean).length;
  const go = (): boolean => {
    if (!left) return true;
    if (!work.spend()) return false;
    const key = board.join('');
    if (dead.has(key)) return false;
    const list = moves(p, board);
    // Take pairs for the most hemmed-in numbers first.
    const count = new Map<number, number>();
    for (const m of list) for (const i of m) count.set(i, (count.get(i) ?? 0) + 1);
    const rank = (m: Pair) => Math.min(count.get(m[0])!, count.get(m[1])!);
    list.sort((x, y) => rank(x) - rank(y));
    for (const m of list) {
      const [a, b] = m;
      board[a] = board[b] = 0;
      left -= 2;
      path.push(m);
      if (go()) return true;
      path.pop();
      left += 2;
      board[a] = p.nums[a];
      board[b] = p.nums[b];
      if (work.done) return false;
    }
    dead.add(key);
    return false;
  };
  return go() ? path : null;
}

const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

export function spell(p: Puzzle, way: readonly Pair[]): string {
  const rows: string[] = [];
  for (let r = 0; r < p.rows; r++) rows.push(p.nums.slice(r * p.cols, (r + 1) * p.cols).join(''));
  return `${rows.join('/')}=${way.map(([a, b]) => ABC[a] + ABC[b]).join('')}`;
}

export function parse(text: string): { puzzle: Puzzle; way: Pair[] | null } {
  const bad = new Error('A puzzle is rows of digits split by /, like 3471/2589/6613');
  const m = /^([1-9]+(?:\/[1-9]+)+)(?:=([A-Za-z0-9]+))?$/.exec(text);
  if (!m) throw bad;
  const lines = m[1].split('/');
  const cols = lines[0].length;
  const nums = lines.join('').split('').map(Number);
  if (cols < 2 || cols > 8 || lines.length > 8 || nums.length > ABC.length) throw bad;
  if (nums.length % 2 || lines.some((l) => l.length !== cols)) throw bad;
  const puzzle = { rows: lines.length, cols, nums };
  if (!m[2]) return { puzzle, way: null };
  const way: Pair[] = [];
  const board = nums.slice();
  for (let k = 0; k < m[2].length; k += 2) {
    const a = ABC.indexOf(m[2][k]);
    const b = ABC.indexOf(m[2][k + 1] ?? '-');
    if (a < 0 || b < 0 || why(puzzle, board, a, b))
      throw new Error("The way after = doesn't clear the board");
    way.push(pair(a, b));
    board[a] = board[b] = 0;
  }
  if (!done({ ...puzzle, steps: way })) throw new Error("The way after = doesn't clear the board");
  return { puzzle, way };
}

/** Reads puzzles with their stored way, and lets the bot find that way in the bank. */
export function solver(bank: string) {
  const known = new WeakMap<Puzzle, Pair[]>();
  return {
    read(text: string): Puzzle {
      const { puzzle, way } = parse(text);
      const found = way ?? search(puzzle);
      if (!found) throw new Error('No way to clear this board was found. Add one after =');
      known.set(puzzle, found);
      return puzzle;
    },
    solve(p: Puzzle): Pair[] | null {
      const hit = known.get(p);
      if (hit) return hit;
      const key = spell(p, []);
      const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
      if (at > 0 || bank.startsWith(key)) {
        const end = bank.indexOf('\n', at);
        return parse(bank.slice(at, end < 0 ? undefined : end)).way;
      }
      return search(p);
    },
  };
}

/** Takes back pairs until the board can be cleared again, then clears one more. */
export function help(s: Puzzle & { steps: Pair[]; solution: Pair[] }): Pair[] {
  const key = (m: Pair) => pair(m[0], m[1]).join();
  const stored = new Set(s.solution.map(key));
  let k = 0;
  while (k < s.steps.length && stored.has(key(s.steps[k]))) k++;
  const mine = s.steps.slice();
  if (k < mine.length) {
    const way = search(s, after(s, mine), 120);
    if (way) return [...mine, way[0]];
    mine.length = k;
  }
  const taken = new Set(mine.map(key));
  return [...mine, s.solution.find((m) => !taken.has(key(m)))!];
}
