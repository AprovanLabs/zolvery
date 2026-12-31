// Rules and solver for Garden Plots. A garden is written as its size, a colon,
// and each number as `place=area`, such as `4:0=4,5=8,15=4`. Places count row
// by row from the top left, starting at 0.

import { type Solutions, solutions } from 'zolvery';

export interface Garden {
  size: number;
  /** The number in each square, or 0. */
  clues: number[];
}

/** A rectangle of squares. */
export interface Plot {
  top: number;
  left: number;
  rows: number;
  cols: number;
}

export const MOST = 144;

export function read(text: string): Garden {
  const m = /^(\d{1,2}):([\d=,]+)$/.exec(text);
  const size = m ? Number(m[1]) : 0;
  if (!m || size < 3 || size > 12)
    throw new Error('A garden is a size from 3 to 12, like 4:0=8,15=8');
  const clues: number[] = new Array(size * size).fill(0);
  let total = 0;
  for (const part of m[2].split(',')) {
    const p = /^(\d{1,3})=(\d{1,3})$/.exec(part);
    const at = p ? Number(p[1]) : -1;
    const area = p ? Number(p[2]) : 0;
    if (at < 0 || at >= clues.length || area < 1 || clues[at]) {
      throw new Error('Each number is written place=area, once per place');
    }
    clues[at] = area;
    total += area;
  }
  if (total !== clues.length) throw new Error(`The numbers must add up to ${clues.length}`);
  return { size, clues };
}

export const spell = (g: Garden) =>
  `${g.size}:${g.clues.flatMap((a, i) => (a ? [`${i}=${a}`] : [])).join(',')}`;

export const areaOf = (p: Plot) => p.rows * p.cols;

export function between(size: number, a: number, b: number): Plot {
  const r1 = Math.floor(a / size);
  const r2 = Math.floor(b / size);
  const c1 = a % size;
  const c2 = b % size;
  return {
    top: Math.min(r1, r2),
    left: Math.min(c1, c2),
    rows: Math.abs(r1 - r2) + 1,
    cols: Math.abs(c1 - c2) + 1,
  };
}

export function squaresOf(size: number, p: Plot): number[] {
  const out: number[] = [];
  for (let r = 0; r < p.rows; r++)
    for (let c = 0; c < p.cols; c++) out.push((p.top + r) * size + p.left + c);
  return out;
}

/** Why a plot can't be planted, or ''. */
export function fault(g: Garden, p: Plot): string {
  const inside = squaresOf(g.size, p).filter((i) => g.clues[i]);
  if (!inside.length) return 'Each plot needs one number inside it.';
  if (inside.length > 1) return 'A plot holds only one number.';
  const want = g.clues[inside[0]];
  const got = areaOf(p);
  return got === want
    ? ''
    : `That plot has ${got} ${got === 1 ? 'square' : 'squares'} and needs ${want}.`;
}

/** Every rectangle of the right size around the number at `at` alone. */
export function options(g: Garden, at: number): Plot[] {
  const n = g.size;
  const area = g.clues[at];
  const r = Math.floor(at / n);
  const c = at % n;
  const out: Plot[] = [];
  for (let rows = 1; rows <= Math.min(n, area); rows++) {
    if (area % rows) continue;
    const cols = area / rows;
    if (cols > n) continue;
    for (let top = Math.max(0, r - rows + 1); top <= r && top + rows <= n; top++) {
      for (let left = Math.max(0, c - cols + 1); left <= c && left + cols <= n; left++) {
        let alone = true;
        for (let y = top; y < top + rows && alone; y++)
          for (let x = left; x < left + cols; x++) {
            const i = y * n + x;
            if (i !== at && g.clues[i]) {
              alone = false;
              break;
            }
          }
        if (alone) out.push({ top, left, rows, cols });
      }
    }
  }
  return out;
}

export const spotsOf = (g: Garden) => g.clues.flatMap((a, i) => (a ? [i] : []));

/** Counts the ways to divide the garden. Each square of an answer holds its plot's number, from 1. */
export function search(g: Garden, limit = 2, nodes = 400): Solutions<number[]> {
  const spots = spotsOf(g);
  const all = spots.map((at) => options(g, at).map((p) => squaresOf(g.size, p)));
  const cells: number[] = new Array(g.size * g.size).fill(0);
  const placed = spots.map(() => false);
  let count = 0;
  const free = (sq: number[]) => {
    for (let k = 0; k < sq.length; k++) if (cells[sq[k]]) return false;
    return true;
  };
  type Choice = [number, number[]];
  return solutions<number[], Choice>(
    {
      choices() {
        if (count === spots.length) return null;
        const open: Choice[][] = [];
        const ways: number[] = new Array(cells.length).fill(0);
        let best: Choice[] | null = null;
        for (let k = 0; k < spots.length; k++) {
          if (placed[k]) continue;
          const list: Choice[] = [];
          for (const sq of all[k]) {
            if (!free(sq)) continue;
            list.push([k, sq]);
            for (let j = 0; j < sq.length; j++) ways[sq[j]]++;
          }
          if (!list.length) return [];
          if (list.length === 1) return list;
          open.push(list);
          if (!best || list.length < best.length) best = list;
        }
        // A square only a few plots can reach is a good place to branch.
        let rare = -1;
        for (let i = 0; i < cells.length; i++) {
          if (cells[i]) continue;
          if (!ways[i]) return [];
          if (ways[i] < best!.length && (rare < 0 || ways[i] < ways[rare])) rare = i;
        }
        if (rare < 0) return best;
        const out: Choice[] = [];
        for (const list of open) for (const ch of list) if (ch[1].indexOf(rare) >= 0) out.push(ch);
        return out;
      },
      play([k, sq]) {
        placed[k] = true;
        count++;
        for (const i of sq) cells[i] = k + 1;
      },
      undo([k, sq]) {
        placed[k] = false;
        count--;
        for (const i of sq) cells[i] = 0;
      },
      answer: () => cells.slice(),
    },
    limit,
    nodes,
  );
}

/** Planting a plot clears any other plot it overlaps. */
export function write(cells: number[], i: number, v: number) {
  const old = cells[i];
  if (old && v && old !== v)
    for (let j = 0; j < cells.length; j++) if (cells[j] === old) cells[j] = 0;
  cells[i] = v;
}

/** The fills that plant plot `p`, or none when it is not a proper plot. */
export function planting(g: Garden, p: Plot): [number, number][] {
  const sq = squaresOf(g.size, p);
  const at = sq.find((i) => g.clues[i])!;
  const v = spotsOf(g).indexOf(at) + 1;
  return sq.map((i) => [i, v]);
}

/** The number of a plot the player can most easily work out. */
export function next(s: Garden & { cells: number[]; solution: number[] }): number {
  const spots = spotsOf(s);
  let best = -1;
  let least = 1e9;
  spots.forEach((at, k) => {
    if (
      s.cells[at] === k + 1 &&
      s.cells.every((v, i) => (v === k + 1) === (s.solution[i] === k + 1))
    )
      return;
    const n = options(s, at).filter((p) => squaresOf(s.size, p).every((i) => !s.cells[i])).length;
    if (n < least) {
      least = n;
      best = at;
    }
  });
  return best;
}

// The bank stores each number as the gap since the one before and its area.
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function pack(g: Garden): string {
  let out = DIGITS[g.size];
  let last = -1;
  for (const i of spotsOf(g)) {
    let gap = i - last - 1;
    for (; gap >= DIGITS.length; gap -= DIGITS.length) out += '-';
    out += DIGITS[gap] + DIGITS[g.clues[i]];
    last = i;
  }
  return out;
}

export function unpack(text: string): Garden {
  const size = DIGITS.indexOf(text[0]);
  const clues: number[] = new Array(size * size).fill(0);
  let at = 0;
  for (let k = 1; k < text.length; k++) {
    if (text[k] === '-') {
      at += DIGITS.length;
      continue;
    }
    at += DIGITS.indexOf(text[k]);
    clues[at++] = DIGITS.indexOf(text[++k]);
  }
  return { size, clues };
}
