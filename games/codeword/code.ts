// Codeword grids. A puzzle's text is its solved grid, rows split by "/", with
// "." between words. Starter letters are written in capitals, as in
// "cAt/o../w..". One capital gives that letter away everywhere.

export const ABC = 'abcdefghijklmnopqrstuvwxyz';
export const LARGEST = 10;

/** A letter as a cell value, 1 for A. */
export const numberOf = (l: string) => l.charCodeAt(0) - 96;
export const letterOf = (v: number) => (v ? ABC[v - 1] : '');

export interface Puzzle {
  rows: number;
  cols: number;
  /** The number in each square, from 1, or 0 for a gap. Cell `n - 1` of the sheet holds the guess for `n`. */
  code: number[];
}

export interface Coded {
  puzzle: Puzzle;
  solution: number[];
  given: number[];
}

export interface Slot {
  cells: number[];
  down: boolean;
}

/** Every run of two or more squares, in reading order. */
export function slotsOf({ rows, cols, code }: Puzzle): Slot[] {
  const out: Slot[] = [];
  const on = (r: number, c: number) =>
    r >= 0 && c >= 0 && r < rows && c < cols && code[r * cols + c] > 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!on(r, c)) continue;
      for (const down of [false, true]) {
        const dr = down ? 1 : 0;
        const dc = 1 - dr;
        if (on(r - dr, c - dc) || !on(r + dr, c + dc)) continue;
        const cells: number[] = [];
        for (let y = r, x = c; on(y, x); y += dr, x += dc) cells.push(y * cols + x);
        out.push({ cells, down });
      }
    }
  }
  return out;
}

/** Numbers 1 to `n` in an order fixed by the text. */
function numbering(text: string, n: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  const order = Array.from({ length: n }, (_, i) => i + 1);
  for (let i = n - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    const j = (h >>> 0) % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function encode(text: string): Coded {
  const lines = text.trim().split(/[\s/|]+/);
  const rows = lines.length;
  const cols = lines[0].length;
  if (rows < 3 || cols < 3 || rows > LARGEST || cols > LARGEST) {
    throw new Error(`A grid has 3 to ${LARGEST} rows and columns`);
  }
  if (lines.some((l) => l.length !== cols || !/^[a-zA-Z.#]+$/.test(l))) {
    throw new Error('Write rows of equal length, with letters and "." for gaps, split by "/"');
  }
  const raw = lines.join('').replace(/#/g, '.');
  const flat = raw.toLowerCase();
  const letters: string[] = [];
  for (const c of flat) if (c !== '.' && !letters.includes(c)) letters.push(c);
  const order = numbering(flat, letters.length);
  const code = [...flat].map((c) => (c === '.' ? 0 : order[letters.indexOf(c)]));
  const puzzle = { rows, cols, code };

  const slots = slotsOf(puzzle);
  if (slots.length < 2) throw new Error('A grid needs at least two words');
  if (slots.some((s) => s.cells.length < 3)) throw new Error('Every word needs three letters');
  const covered = new Set(slots.flatMap((s) => s.cells));
  if (covered.size !== code.filter(Boolean).length) {
    throw new Error('Every square must be part of a word');
  }
  const words = slots.map((s) => s.cells.map((i) => flat[i]).join(''));
  if (new Set(words).size < words.length) throw new Error('Use each word once');

  const solution = letters.map(() => 0);
  const given = letters.map(() => 0);
  letters.forEach((l, k) => {
    solution[order[k] - 1] = numberOf(l);
    if (raw.includes(l.toUpperCase())) given[order[k] - 1] = numberOf(l);
  });
  return { puzzle, solution, given };
}

/** Finds the stored puzzle behind a coded grid, for the bot. */
export function recall(bank: string, p: Puzzle): number[] | null {
  const size = p.rows * (p.cols + 1) - 1;
  const fits = (at: number) => {
    if (bank[at + p.cols] !== '/') return false;
    for (let r = 0; r < p.rows; r++) {
      for (let c = 0; c < p.cols; c++) {
        const ch = bank[at + r * (p.cols + 1) + c];
        if ((ch === '.') !== !p.code[r * p.cols + c]) return false;
      }
    }
    return true;
  };
  for (let at = 0; at < bank.length; ) {
    let end = bank.indexOf('\n', at);
    if (end < 0) end = bank.length;
    if (end - at === size && fits(at)) {
      const c = encode(bank.slice(at, end));
      if (c.puzzle.code.every((v, i) => v === p.code[i])) return c.solution;
    }
    at = end + 1;
  }
  return null;
}

/** Moves a letter from wherever else it was guessed. */
export function write(
  cells: number[],
  cell: number,
  value: number,
  s: Puzzle & { fixed?: number[] },
) {
  if (value) {
    const was = cells.indexOf(value);
    if (was >= 0 && was !== cell) {
      if (s.fixed?.includes(was)) return;
      cells[was] = 0;
    }
  }
  cells[cell] = value;
}

/** The unfinished word with the largest share of its squares filled. */
export function ripest(slots: Slot[], filled: (i: number) => boolean): number {
  let best = -1;
  let top = -1;
  slots.forEach((s, k) => {
    const n = s.cells.filter(filled).length;
    if (n === s.cells.length) return;
    const share = n / s.cells.length + n * 0.01;
    if (share > top) [best, top] = [k, share];
  });
  return best;
}

/** A hint helps with the word nearest to done. */
export function next(s: Puzzle & { cells: number[]; solution: number[] }): number {
  const slots = slotsOf(s);
  const right = (i: number) => s.cells[s.code[i] - 1] === s.solution[s.code[i] - 1];
  const k = ripest(slots, right);
  if (k < 0) return -1;
  return s.code[slots[k].cells.find((i) => !right(i))!] - 1;
}
