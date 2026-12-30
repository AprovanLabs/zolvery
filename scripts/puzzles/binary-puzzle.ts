import {
  cellsOf,
  find,
  legal,
  lines,
  narrow,
  type Pair,
  spell,
  start,
  vary,
} from '../../games/binary-puzzle/binary';
import type { Random, Strength } from '../../packages/kit/src/api';
import { fill } from './bank';

const PLAN: Record<Strength, { n: number; keep: number; hard: [number, number] }> = {
  easy: { n: 6, keep: 14, hard: [0, 0] },
  medium: { n: 8, keep: 20, hard: [1, 3] },
  hard: { n: 10, keep: 0, hard: [4, 99] },
};

function filled(n: number, r: Random): number[] {
  const rows: number[] = [];
  const every = legal(n);
  const ok = (x: number) => {
    const k = rows.length;
    if (rows.includes(x)) return false;
    for (let c = 0; c < n; c++) {
      const b = (x >> c) & 1;
      if (k >= 2 && ((rows[k - 1] >> c) & 1) === b && ((rows[k - 2] >> c) & 1) === b) return false;
      let ones = b;
      for (const y of rows) ones += (y >> c) & 1;
      if (ones > n / 2 || k + 1 - ones > n / 2) return false;
    }
    return true;
  };
  let budget = 2000;
  const go = (): boolean => {
    if (rows.length === n) {
      const cols = new Set<number>();
      for (let c = 0; c < n; c++) cols.add(rows.reduce((x, y, k) => x | (((y >> c) & 1) << k), 0));
      return cols.size === n;
    }
    for (const x of r.shuffle(every)) {
      if (--budget < 0) return false;
      if (!ok(x)) continue;
      rows.push(x);
      if (go()) return true;
      rows.pop();
    }
    return false;
  };
  if (!go()) return [];
  return cellsOf(
    n,
    rows.map((x) => [x]),
  );
}

/** Applies the two plain rules until nothing changes. */
function plain(n: number, g: number[], all: number[][]) {
  let moved = true;
  while (moved) {
    moved = false;
    for (const line of all) {
      const at = (m: number) => (m < 0 || m >= n ? -1 : g[line[m]]);
      const set = (m: number, v: number) => {
        if (at(m) === 0) {
          g[line[m]] = v;
          moved = true;
        }
      };
      for (let m = 0; m < n; m++) {
        const v = at(m);
        if (!v) continue;
        if (at(m + 1) === v) {
          set(m - 1, 3 - v);
          set(m + 2, 3 - v);
        }
        if (at(m + 2) === v) set(m + 1, 3 - v);
      }
      for (const v of [1, 2]) {
        if (line.filter((i) => g[i] === v).length === n / 2)
          for (let m = 0; m < n; m++) set(m, 3 - v);
      }
    }
  }
}

/** How many times a harder step is needed, or -1 when line logic fails. */
function grade(p: Pair, most: number): number {
  const n = p.size;
  const all = lines(n);
  const g = p.given.slice();
  for (let steps = 0; ; steps++) {
    plain(n, g, all);
    if (!g.includes(0)) return steps;
    if (steps >= most) return -1;
    const fit = start({ size: n, given: g });
    // One line at a time, the way a person looks ahead.
    let found = false;
    const order = [...all.keys()].sort((a, b) => fit[a].length - fit[b].length);
    for (const k of order) {
      if (fit[k].length < 2) continue;
      const side = k < n ? 0 : n;
      const full = fit.slice(side, side + n).flatMap((f) => (f.length === 1 ? f : []));
      const list = fit[k].filter((x) => !full.includes(x));
      if (!list.length) return -1;
      const and = list.reduce((a, b) => a & b);
      const or = list.reduce((a, b) => a | b);
      all[k].forEach((i, m) => {
        if (g[i]) return;
        if ((and >> m) & 1) g[i] = 2;
        else if (!((or >> m) & 1)) g[i] = 1;
        else return;
        found = true;
      });
      if (found) break;
    }
    if (!found) return -1;
  }
}

function make(level: Strength, r: Random): string | null {
  const { n, keep, hard } = PLAN[level];
  const full = filled(n, r);
  if (full.length !== n * n) return null;
  const given = full.slice();
  let left = n * n;
  for (const i of r.shuffle([...given.keys()])) {
    if (left <= keep) break;
    given[i] = 0;
    if (grade({ size: n, given }, hard[1]) < 0) given[i] = full[i];
    else left--;
  }
  const p = { size: n, given };
  const steps = grade(p, hard[1]);
  if (steps < hard[0]) return null;
  const fit = start(p);
  if (!narrow(n, fit) || fit.some((f) => f.length !== 1)) return null;
  const found = find(p);
  if (found.found !== 1 || found.list[0].join() !== full.join()) return null;
  return spell(p);
}

const same = (p: string) =>
  [0, 1, 2, 3, 4, 5, 6, 7].flatMap((w) => [vary(p, w, false), vary(p, w, true)]).sort()[0];

await fill('binary-puzzle', { make, same });
