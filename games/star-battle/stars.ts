import { type Solutions, solutions, turnBoard } from 'zolvery';

export const CROSS = 1;
export const STAR = 2;

export interface Sky {
  size: number;
  /** The region of each cell, numbered in reading order. */
  regions: number[];
}

/** Numbers regions in the order they first appear. */
export function tidy(regions: readonly number[]): number[] {
  const seen = new Map<number, number>();
  return regions.map((r) => {
    if (!seen.has(r)) seen.set(r, seen.size);
    return seen.get(r)!;
  });
}

const LETTERS = 'abcdefghij';

export function spell({ size, regions }: Sky): string {
  const rows: string[] = [];
  for (let r = 0; r < size; r++) {
    rows.push(
      regions
        .slice(r * size, r * size + size)
        .map((k) => LETTERS[k])
        .join(''),
    );
  }
  return rows.join('/');
}

function whole(regions: number[], size: number, k: number): boolean {
  const all = regions.flatMap((x, i) => (x === k ? [i] : []));
  if (!all.length) return false;
  const seen = new Set([all[0]]);
  const todo = [all[0]];
  while (todo.length) {
    const i = todo.pop()!;
    const c = i % size;
    for (const j of [i - size, i + size, c > 0 ? i - 1 : -1, c < size - 1 ? i + 1 : -1]) {
      if (regions[j] === k && !seen.has(j)) {
        seen.add(j);
        todo.push(j);
      }
    }
  }
  return seen.size === all.length;
}

export function read(text: string): Sky {
  const rows = text.toLowerCase().split('/');
  const size = rows.length;
  const ok =
    size >= 5 &&
    size <= 10 &&
    rows.every(
      (r) => r.length === size && [...r].every((ch) => LETTERS.slice(0, size).includes(ch)),
    );
  const bad = (): never => {
    throw new Error(
      `A puzzle is 5 to 10 rows split by /, with one unbroken region per letter from a`,
    );
  };
  if (!ok) bad();
  const regions = tidy([...rows.join('')].map((ch) => LETTERS.indexOf(ch)));
  for (let k = 0; k < size; k++) if (!whole(regions, size, k)) bad();
  return { size, regions };
}

export const vary = (text: string, way: number) => {
  const { size, regions } = read(text);
  return spell({ size, regions: tidy(turnBoard(regions, size, size, way)) });
};

/** Finds placements of one star per row, column, and region. */
export function find({ size, regions }: Sky, limit = 2, nodes = 2500): Solutions<number[]> {
  const n = size;
  const groups: number[][] = Array.from({ length: n * 3 }, () => []);
  for (let i = 0; i < n * n; i++) {
    groups[Math.floor(i / n)].push(i);
    groups[n + (i % n)].push(i);
    groups[2 * n + regions[i]].push(i);
  }
  const blocked = new Int16Array(n * n);
  const taken = new Uint8Array(n * 3);
  const stars: number[] = [];
  const mark = (i: number, by: number) => {
    const r = Math.floor(i / n);
    const c = i % n;
    for (const g of [r, n + c, 2 * n + regions[i]]) {
      taken[g] = by > 0 ? 1 : 0;
      for (const j of groups[g]) blocked[j] += by;
    }
    for (let y = Math.max(0, r - 1); y <= Math.min(n - 1, r + 1); y++) {
      for (let x = Math.max(0, c - 1); x <= Math.min(n - 1, c + 1); x++) {
        if (y !== r && x !== c) blocked[y * n + x] += by;
      }
    }
  };
  return solutions<number[], number>(
    {
      choices() {
        if (stars.length === n) return null;
        let best = -1;
        let fewest = n * n + 1;
        for (let g = 0; g < n * 3; g++) {
          if (taken[g]) continue;
          let k = 0;
          const list = groups[g];
          for (let m = 0; m < list.length; m++) if (!blocked[list[m]]) k++;
          if (k < fewest) {
            fewest = k;
            best = g;
            if (k <= 1) break;
          }
        }
        return groups[best].filter((i) => !blocked[i]);
      },
      play(i) {
        stars.push(i);
        mark(i, 1);
      },
      undo(i) {
        stars.pop();
        mark(i, -1);
      },
      answer() {
        const out = Array<number>(n * n).fill(0);
        for (const i of stars) out[i] = STAR;
        return out;
      },
    },
    limit,
    nodes,
  );
}

/** Why two stars can't both stand, or null. */
export function clash({ size, regions }: Sky, a: number, b: number): string | null {
  const dr = Math.abs(Math.floor(a / size) - Math.floor(b / size));
  const dc = Math.abs((a % size) - (b % size));
  if (!dr) return 'Two stars share a row.';
  if (!dc) return 'Two stars share a column.';
  if (regions[a] === regions[b]) return 'Two stars share a region.';
  if (dr <= 1 && dc <= 1) return "Stars can't touch, even at a corner.";
  return null;
}

/** The unsolved star in the smallest region. */
export function easiest(s: Sky & { cells: number[]; solution: number[] }): number {
  const area = Array<number>(s.size).fill(0);
  for (const k of s.regions) area[k]++;
  let best = -1;
  s.solution.forEach((v, i) => {
    if (v && s.cells[i] !== v && (best < 0 || area[s.regions[i]] < area[s.regions[best]])) best = i;
  });
  return best;
}

/** The cells a star rules out. */
export function ruledOut({ size, regions }: Sky, a: number): number[] {
  return regions.flatMap((_, b) => (b !== a && clash({ size, regions }, a, b) ? [b] : []));
}
