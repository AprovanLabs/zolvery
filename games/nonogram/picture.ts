// Rules and solver for Nonogram. A picture is written as an optional title, a
// bar, and rows split by slashes, with # for a shaded square and . for a blank
// one: `Plus|..#../..#../#####/..#../..#..`. Players see only the runs.

export const CROSS = 1;
export const SHADE = 2;

export interface Picture {
  size: number;
  /** What the picture shows. Hidden until solved. */
  title: string;
  rows: number[][];
  cols: number[][];
}

const lines = new Map<number, number[][]>();
/** The squares of every row, then of every column. */
export function linesOf(n: number): number[][] {
  let out = lines.get(n);
  if (!out) {
    out = [];
    for (let r = 0; r < n; r++) {
      const line: number[] = [];
      for (let c = 0; c < n; c++) line.push(r * n + c);
      out.push(line);
    }
    for (let c = 0; c < n; c++) {
      const line: number[] = [];
      for (let r = 0; r < n; r++) line.push(r * n + c);
      out.push(line);
    }
    lines.set(n, out);
  }
  return out;
}

export function runs(cells: readonly number[], line: readonly number[]): number[] {
  const out: number[] = [];
  let n = 0;
  for (const i of line) {
    if (cells[i] === SHADE) n++;
    else if (n) {
      out.push(n);
      n = 0;
    }
  }
  if (n) out.push(n);
  return out;
}

export const sameRuns = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((v, k) => v === b[k]);

export function pictureOf(size: number, cells: readonly number[], title = ''): Picture {
  const all = linesOf(size).map((line) => runs(cells, line));
  return { size, title, rows: all.slice(0, size), cols: all.slice(size) };
}

export function spell(size: number, cells: readonly number[], title = ''): string {
  const rows = linesOf(size)
    .slice(0, size)
    .map((line) => line.map((i) => (cells[i] === SHADE ? '#' : '.')).join(''));
  return `${title ? `${title}|` : ''}${rows.join('/')}`;
}

export function read(text: string): Picture {
  const bar = text.indexOf('|');
  const title = bar < 0 ? '' : text.slice(0, bar).trim();
  const rows = text
    .slice(bar + 1)
    .trim()
    .split('/');
  const size = rows.length;
  if (title.length > 30 || /[<>]/.test(title)) throw new Error('A title is up to 30 characters');
  if (size < 5 || size > 15 || rows.some((r) => r.length !== size || !/^[.#]+$/.test(r))) {
    throw new Error('A picture is a square of 5 to 15 rows like ..#../#####');
  }
  const cells: number[] = [];
  for (const r of rows) for (const ch of r) cells.push(ch === '#' ? SHADE : 0);
  return pictureOf(size, cells, title);
}

// The bank packs six squares into each character.
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function pack(size: number, cells: readonly number[], title: string): string {
  let out = '';
  for (let i = 0; i < cells.length; i += 6) {
    let v = 0;
    for (let k = 0; k < 6; k++) v = v * 2 + (cells[i + k] === SHADE ? 1 : 0);
    out += DIGITS[v];
  }
  return `${size.toString(36)}${out}${title}`;
}

export function unpack(text: string): string {
  const size = parseInt(text[0], 36);
  const n = Math.ceil((size * size) / 6);
  const cells: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = DIGITS.indexOf(text[i + 1]);
    for (let k = 5; k >= 0; k--) cells.push((v >> k) & 1 ? SHADE : 0);
  }
  return spell(size, cells.slice(0, size * size), text.slice(n + 1));
}

/**
 * Settles what every way of laying the runs in one line agrees on. Cells are
 * 0 for unknown, CROSS, or SHADE. Returns the new line, or null when no way fits.
 */
export function settle(clue: readonly number[], line: readonly number[]): number[] | null {
  const n = line.length;
  const m = clue.length;
  // Shaded squares before each position, to test a run quickly.
  const crosses = [0];
  for (let i = 0; i < n; i++) crosses.push(crosses[i] + (line[i] === CROSS ? 1 : 0));
  const fits = (i: number, len: number) =>
    i + len <= n && crosses[i + len] === crosses[i] && (i + len === n || line[i + len] !== SHADE);
  const w = n + 2;
  // after[k][i]: runs from k on can fill the line from i on.
  const after = new Uint8Array((m + 1) * w);
  after[m * w + n] = after[m * w + n + 1] = 1;
  for (let k = m; k >= 0; k--) {
    for (let i = n - 1; i >= 0; i--) {
      let ok = line[i] !== SHADE && after[k * w + i + 1] === 1;
      if (!ok && k < m && fits(i, clue[k])) ok = after[(k + 1) * w + i + clue[k] + 1] === 1;
      after[k * w + i] = ok ? 1 : 0;
    }
  }
  if (!after[0]) return null;
  const reach = new Uint8Array((m + 1) * w);
  reach[0] = 1;
  const blank = new Uint8Array(n + 1);
  const shade = new Int16Array(n + 2);
  for (let k = 0; k <= m; k++) {
    for (let i = 0; i < n; i++) {
      if (!reach[k * w + i]) continue;
      if (line[i] !== SHADE && after[k * w + i + 1]) {
        blank[i] = 1;
        reach[k * w + i + 1] = 1;
      }
      if (k < m && fits(i, clue[k]) && after[(k + 1) * w + i + clue[k] + 1]) {
        shade[i]++;
        shade[i + clue[k]]--;
        blank[i + clue[k]] = 1;
        reach[(k + 1) * w + i + clue[k] + 1] = 1;
      }
    }
  }
  const out: number[] = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += shade[i];
    out.push(s && !blank[i] ? SHADE : !s && blank[i] ? CROSS : 0);
  }
  return out;
}

/** Works through the lines until nothing more follows. */
export function deduce(p: Picture, start?: readonly number[]) {
  const n = p.size;
  const all = linesOf(n);
  const clues = p.rows.concat(p.cols);
  const cells: number[] = start ? start.slice() : new Array(n * n).fill(0);
  const due = new Uint8Array(2 * n).fill(1);
  let passes = 0;
  for (let moved = true; moved; ) {
    moved = false;
    passes++;
    for (let l = 0; l < 2 * n; l++) {
      if (!due[l]) continue;
      due[l] = 0;
      const line = all[l];
      const got = settle(
        clues[l],
        line.map((i) => cells[i]),
      );
      if (!got) return null;
      for (let k = 0; k < n; k++) {
        if (got[k] && !cells[line[k]]) {
          cells[line[k]] = got[k];
          due[l < n ? n + k : k] = 1;
          moved = true;
        }
      }
    }
  }
  return { cells, passes };
}

/** The picture, when reasoning line by line finds all of it. */
export function solve(p: Picture): number[] | null {
  const d = deduce(p);
  if (!d || d.cells.indexOf(0) >= 0) return null;
  return d.cells.map((v) => (v === SHADE ? SHADE : 0));
}

/** A square the player could work out next. */
export function next(s: Picture & { cells: number[]; solution: number[] }): number {
  const known = s.cells.map((v, i) => (v && (v === SHADE) === (s.solution[i] === SHADE) ? v : 0));
  const all = linesOf(s.size);
  const clues = s.rows.concat(s.cols);
  let best = -1;
  let most = 0;
  for (let l = 0; l < all.length; l++) {
    const line = all[l];
    const got = settle(
      clues[l],
      line.map((i) => known[i]),
    );
    if (!got) continue;
    const fresh = line.filter((_, k) => got[k] === SHADE && !known[line[k]]);
    if (fresh.length > most) {
      most = fresh.length;
      best = fresh[0];
    }
  }
  return best;
}
