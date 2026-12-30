import { type Solutions, solutions, turnBoard } from 'zolvery';

export interface Pair {
  size: number;
  /** 0 for an empty cell, 1 or 2 for a fixed symbol. */
  given: number[];
}

const MARKS = '.ab';

export function spell({ size, given }: Pair): string {
  const rows: string[] = [];
  for (let r = 0; r < size; r++) {
    rows.push(
      given
        .slice(r * size, r * size + size)
        .map((v) => MARKS[v])
        .join(''),
    );
  }
  return rows.join('/');
}

export function read(text: string): Pair {
  const rows = text.split('/');
  const size = rows.length;
  if (
    ![4, 6, 8, 10].includes(size) ||
    !rows.every((r) => r.length === size && /^[.ab]+$/.test(r))
  ) {
    throw new Error('A puzzle is 4, 6, 8, or 10 rows split by /, using a, b, and . for empty');
  }
  return { size, given: [...rows.join('')].map((ch) => MARKS.indexOf(ch)) };
}

export function vary(text: string, way: number, swap: boolean): string {
  const { size, given } = read(text);
  const turned = turnBoard(given, size, size, way);
  return spell({ size, given: swap ? turned.map((v) => (v ? 3 - v : 0)) : turned });
}

/** The cells of each row, then of each column. */
export function lines(n: number): number[][] {
  const out: number[][] = [];
  for (let k = 0; k < 2 * n; k++) {
    const line: number[] = [];
    for (let m = 0; m < n; m++) line.push(k < n ? k * n + m : m * n + k - n);
    out.push(line);
  }
  return out;
}

const cache = new Map<number, number[]>();
/** Every legal line of length n, as bits. */
export function legal(n: number): number[] {
  let out = cache.get(n);
  if (out) return out;
  out = [];
  for (let x = 0; x < 1 << n; x++) {
    let ones = 0;
    for (let b = x; b; b &= b - 1) ones++;
    if (ones !== n / 2) continue;
    const y = x ^ ((1 << n) - 1);
    if (x & (x >> 1) & (x >> 2) || y & (y >> 1) & (y >> 2)) continue;
    out.push(x);
  }
  cache.set(n, out);
  return out;
}

/**
 * Narrows the lines that can still fit. `fit[k]` lists what line k may be.
 * Returns false on a contradiction.
 */
export function narrow(n: number, fit: number[][], unique = true): boolean {
  const all = (1 << n) - 1;
  let changed = true;
  while (changed) {
    changed = false;
    for (let k = 0; k < 2 * n; k++) {
      const list = fit[k];
      if (!list.length) return false;
      let and = all;
      let or = 0;
      for (let m = 0; m < list.length; m++) {
        and &= list[m];
        or |= list[m];
      }
      const known = (and | ~or) & all;
      if (!known) continue;
      const base = k < n ? n : 0;
      const bit = 1 << (k % n);
      for (let m = 0; m < n; m++) {
        if (!((known >> m) & 1)) continue;
        const want = (and >> m) & 1 ? bit : 0;
        const other = fit[base + m];
        let keep = 0;
        for (let q = 0; q < other.length; q++) if ((other[q] & bit) === want) keep++;
        if (keep === other.length) continue;
        if (!keep) return false;
        fit[base + m] = other.filter((x) => (x & bit) === want);
        changed = true;
      }
      if (unique && list.length === 1) {
        const x = list[0];
        const side = k < n ? 0 : n;
        for (let j = side; j < side + n; j++) {
          if (j === k) continue;
          const at = fit[j].indexOf(x);
          if (at < 0) continue;
          if (fit[j].length === 1) return false;
          fit[j] = fit[j].slice(0, at).concat(fit[j].slice(at + 1));
          changed = true;
        }
      }
    }
  }
  return true;
}

export function start({ size: n, given }: Pair): number[][] {
  const every = legal(n);
  return lines(n).map((line) => {
    let mask = 0;
    let want = 0;
    line.forEach((i, m) => {
      if (!given[i]) return;
      mask |= 1 << m;
      if (given[i] === 2) want |= 1 << m;
    });
    return every.filter((x) => (x & mask) === want);
  });
}

export function cellsOf(n: number, fit: number[][]): number[] {
  const out: number[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) out.push((fit[r][0] >> c) & 1 ? 2 : 1);
  }
  return out;
}

export function find(p: Pair, limit = 2, nodes = 400): Solutions<number[]> {
  const n = p.size;
  let fit = start(p);
  const saved: number[][][] = [];
  return solutions<number[], [number, number]>(
    {
      choices() {
        if (!narrow(n, fit)) return [];
        let best = -1;
        for (let k = 0; k < 2 * n; k++) {
          if (fit[k].length > 1 && (best < 0 || fit[k].length < fit[best].length)) best = k;
        }
        return best < 0 ? null : fit[best].map((x): [number, number] => [best, x]);
      },
      play([k, x]) {
        saved.push(fit);
        fit = fit.slice();
        fit[k] = [x];
      },
      undo() {
        fit = saved.pop()!;
      },
      answer: () => cellsOf(n, fit),
    },
    limit,
    nodes,
  );
}

/** Cells that break a rule, and a sentence about the first. */
export function faults(n: number, cells: readonly number[]): { bad: Set<number>; why: string } {
  const bad = new Set<number>();
  let why = '';
  const flag = (list: number[], text: string) => {
    for (const i of list) bad.add(i);
    why ||= text;
  };
  const all = lines(n);
  const keys = all.map((line) => line.map((i) => cells[i]).join(''));
  all.forEach((line, k) => {
    const kind = k < n ? 'row' : 'column';
    for (let m = 0; m + 2 < n; m++) {
      const v = cells[line[m]];
      if (v && v === cells[line[m + 1]] && v === cells[line[m + 2]]) {
        flag(line.slice(m, m + 3), 'No more than two alike side by side.');
      }
    }
    for (const v of [1, 2]) {
      const same = line.filter((i) => cells[i] === v);
      if (same.length > n / 2) flag(same, `Each ${kind} holds ${n / 2} of each.`);
    }
    if (keys[k].includes('0')) return;
    for (let j = k + 1; j < (k < n ? n : 2 * n); j++) {
      if (keys[j] === keys[k]) flag([...line, ...all[j]], `No two ${kind}s can match.`);
    }
  });
  return { bad, why };
}

/** An empty cell in the fullest line, where the next step is easiest to see. */
export function easiest(s: Pair & { cells: number[] }): number {
  let best = -1;
  let fewest = s.size + 1;
  for (const line of lines(s.size)) {
    const empty = line.filter((i) => !s.cells[i]);
    if (empty.length && empty.length < fewest) {
      fewest = empty.length;
      best = empty[0];
    }
  }
  return best;
}
