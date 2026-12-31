// Fill-in grids. A puzzle's text is its solved grid, rows split by "/", with
// "." between words. A word before the grid, as in "cart: cart./o..../webs./..e../..d..",
// is filled in at the start.
import { onlySolution, solutions } from 'zolvery';

export const MOST_WORDS = 20;

export interface Puzzle {
  rows: number;
  cols: number;
  /** The grid's shape: "o" for a square and "." for a gap. */
  shape: string;
  /** Every word, shortest first. Cell `k` of the sheet holds 1 + the index of the word in slot `k`. */
  words: string[];
}

export interface Slot {
  cells: number[];
  down: boolean;
}

export function slotsOf({ rows, cols, shape }: Pick<Puzzle, 'rows' | 'cols' | 'shape'>): Slot[] {
  const out: Slot[] = [];
  const on = (r: number, c: number) =>
    r >= 0 && c >= 0 && r < rows && c < cols && shape[r * cols + c] !== '.';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!on(r, c)) continue;
      for (const down of [false, true]) {
        const [dr, dc] = down ? [1, 0] : [0, 1];
        if (on(r - dr, c - dc) || !on(r + dr, c + dc)) continue;
        const cells: number[] = [];
        for (let y = r, x = c; on(y, x); y += dr, x += dc) cells.push(y * cols + x);
        out.push({ cells, down });
      }
    }
  }
  return out;
}

export const order = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** The letter each square shows. The word in slot `top` wins where two disagree. */
export function letters(p: Puzzle, slots: Slot[], placed: readonly number[], top = -1): string[] {
  const out: string[] = Array(p.rows * p.cols).fill('');
  const put = (k: number) => {
    const w = p.words[placed[k] - 1];
    if (!w) return;
    slots[k].cells.forEach((i, n) => {
      out[i] = w[n];
    });
  };
  for (let k = 0; k < slots.length; k++) if (k !== top) put(k);
  if (top >= 0) put(top);
  return out;
}

/** Squares where crossing words disagree. */
export function clashes(p: Puzzle, slots: Slot[], placed: readonly number[]): Set<number> {
  const seen: Record<number, string> = {};
  const out = new Set<number>();
  slots.forEach((s, k) => {
    const w = p.words[placed[k] - 1];
    if (!w) return;
    s.cells.forEach((i, n) => {
      if (seen[i] && seen[i] !== w[n]) out.add(i);
      seen[i] = w[n];
    });
  });
  return out;
}

/** Whether word `v` fits slot `k` among the other placed words. */
export function fits(p: Puzzle, slots: Slot[], placed: readonly number[], k: number, v: number) {
  const w = p.words[v - 1];
  const cells = slots[k].cells;
  if (!w || w.length !== cells.length) return false;
  const shown = letters(
    p,
    slots,
    placed.map((x, j) => (j === k || x === v ? 0 : x)),
  );
  return cells.every((i, n) => !shown[i] || shown[i] === w[n]);
}

export function parse(text: string) {
  const [head, body = head] = text.toLowerCase().split(':');
  const start = body === head ? '' : head.trim();
  const lines = body.trim().split(/[\s/|]+/);
  const rows = lines.length;
  const cols = lines[0].length;
  if (rows < 3 || cols < 3 || rows > 12 || cols > 12) {
    throw new Error('A grid has 3 to 12 rows and columns');
  }
  if (lines.some((l) => l.length !== cols || !/^[a-z.#]+$/.test(l))) {
    throw new Error('Write rows of equal length, with letters and "." for gaps, split by "/"');
  }
  const flat = lines.join('').replace(/#/g, '.');
  const shape = flat.replace(/[a-z]/g, 'o');
  const slots = slotsOf({ rows, cols, shape });
  if (slots.length < 3 || slots.length > MOST_WORDS) {
    throw new Error(`A grid holds 3 to ${MOST_WORDS} words`);
  }
  if (slots.some((s) => s.cells.length < 3)) throw new Error('Every word needs three letters');
  const covered = new Set(slots.flatMap((s) => s.cells));
  if (covered.size !== shape.replace(/\./g, '').length) {
    throw new Error('Every square must be part of a word');
  }
  const spelled = slots.map((s) => s.cells.map((i) => flat[i]).join(''));
  const words = spelled.slice().sort(order);
  if (new Set(words).size < words.length) throw new Error('Use each word once');
  const solution = spelled.map((w) => words.indexOf(w) + 1);
  if (start && !words.includes(start)) throw new Error(`${start} is not in the grid`);
  const given = spelled.map((w, k) => (w === start ? solution[k] : 0));
  const puzzle: Puzzle = { rows, cols, shape, words };
  return { puzzle, slots, solution, given };
}

/** The only way to fill the grid, or null. */
export function solve(p: Puzzle, given: readonly number[] = []): number[] | null {
  const slots = slotsOf(p);
  const placed = slots.map((_, k) => given[k] ?? 0);
  const shown: string[] = Array(p.rows * p.cols).fill('');
  const count: number[] = Array(p.rows * p.cols).fill(0);
  const used = new Set<number>();
  const put = (k: number, v: number) => {
    placed[k] = v;
    used.add(v);
    slots[k].cells.forEach((i, n) => {
      shown[i] = p.words[v - 1][n];
      count[i]++;
    });
  };
  for (let k = 0; k < placed.length; k++) if (placed[k]) put(k, placed[k]);
  const options = (k: number) => {
    const out: [number, number][] = [];
    const cells = slots[k].cells;
    p.words.forEach((w, j) => {
      if (w.length !== cells.length || used.has(j + 1)) return;
      if (cells.every((i, n) => !shown[i] || shown[i] === w[n])) out.push([k, j + 1]);
    });
    return out;
  };
  return onlySolution(
    solutions<number[], [number, number]>(
      {
        choices() {
          let best: [number, number][] | null = null;
          for (let k = 0; k < slots.length; k++) {
            if (placed[k]) continue;
            const o = options(k);
            if (!best || o.length < best.length) best = o;
            if (o.length < 2) break;
          }
          return best;
        },
        play: ([k, v]) => put(k, v),
        undo([k, v]) {
          placed[k] = 0;
          used.delete(v);
          for (const i of slots[k].cells) if (!--count[i]) shown[i] = '';
        },
        answer: () => placed.slice(),
      },
      2,
      1500,
    ),
  );
}

/** Places a word, lifting it from wherever else it was. */
export function write(cells: number[], k: number, v: number, p: Puzzle & { fixed?: number[] }) {
  if (v) {
    const w = p.words[v - 1];
    if (!w || w.length !== slotsOf(p)[k].cells.length) return;
    const was = cells.indexOf(v);
    if (was >= 0 && was !== k) {
      if (p.fixed?.includes(was)) return;
      cells[was] = 0;
    }
  }
  cells[k] = v;
}
