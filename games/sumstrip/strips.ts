// Rules and solver for Sumstrip. A puzzle is written as its digits, row by row,
// then the row totals and the column totals: `1234...|6,8,5,9|4,7,7,10`.
// The first cell of each row holds that row's strip, coded by `code`.
import { type Solutions, solutions } from 'zolvery';

export interface Field {
  size: number;
  nums: number[];
  rows: number[];
  cols: number[];
}

export interface Strip {
  from: number;
  to: number;
  sum: number;
  code: number;
}

export const code = (size: number, from: number, to: number) => from * size + to + 1;
export const span = (size: number, c: number) => ({
  from: Math.floor((c - 1) / size),
  to: (c - 1) % size,
});

export function spell({ nums, rows, cols }: Field) {
  return `${nums.join('')}|${rows.join(',')}|${cols.join(',')}`;
}

export function read(text: string): Field {
  const m = /^([1-9]+)\|(\d{1,2}(?:,\d{1,2})*)\|(\d{1,2}(?:,\d{1,2})*)$/.exec(text);
  const bad = new Error(
    'A puzzle is digits, row totals, and column totals, like 123...|5,6,7|8,4,6',
  );
  if (!m) throw bad;
  const size = Math.round(Math.sqrt(m[1].length));
  if (size * size !== m[1].length || size < 3 || size > 7) throw bad;
  const f: Field = {
    size,
    nums: m[1].split('').map(Number),
    rows: m[2].split(',').map(Number),
    cols: m[3].split(',').map(Number),
  };
  if (f.rows.length !== size || f.cols.length !== size) throw bad;
  return f;
}

/** The same puzzle mirrored left to right, top to bottom, or both. */
export function mirror(text: string, way: number): string {
  const f = read(text);
  const flipX = way & 1;
  const flipY = way & 2;
  const nums: number[] = [];
  for (let r = 0; r < f.size; r++)
    for (let c = 0; c < f.size; c++)
      nums.push(f.nums[(flipY ? f.size - 1 - r : r) * f.size + (flipX ? f.size - 1 - c : c)]);
  return spell({
    size: f.size,
    nums,
    rows: flipY ? f.rows.slice().reverse() : f.rows,
    cols: flipX ? f.cols.slice().reverse() : f.cols,
  });
}

export function write(cells: number[], i: number, value: number, { size }: Field) {
  if (i % size !== 0 || value > size * size) return;
  if (value) {
    const { from, to } = span(size, value);
    if (from > to) return;
  }
  cells[i] = value;
}

export function total({ size, nums }: Field, r: number, from: number, to: number) {
  let sum = 0;
  for (let c = from; c <= to; c++) sum += nums[r * size + c];
  return sum;
}

/** The strips in each row that reach its total. */
export function options(f: Field): Strip[][] {
  const out: Strip[][] = [];
  for (let r = 0; r < f.size; r++) {
    const list: Strip[] = [];
    for (let from = 0; from < f.size; from++) {
      let sum = 0;
      for (let to = from; to < f.size; to++) {
        sum += f.nums[r * f.size + to];
        if (sum === f.rows[r]) list.push({ from, to, sum, code: code(f.size, from, to) });
        if (sum >= f.rows[r]) break;
      }
    }
    out.push(list);
  }
  return out;
}

export interface Deducer {
  start(): Strip[][];
  /** Drops strips that can't fit. False on a contradiction. */
  narrow(can: Strip[][]): boolean;
}

export function deducer(f: Field, all = options(f)): Deducer {
  const n = f.size;
  const add = (r: number, s: Strip, c: number) =>
    c >= s.from && c <= s.to ? f.nums[r * n + c] : 0;
  return {
    start: () => all.slice(),
    narrow(can) {
      let changed = true;
      while (changed) {
        changed = false;
        for (let r = 0; r < n; r++) if (!can[r].length) return false;
        for (let c = 0; c < n; c++) {
          const lo: number[] = [];
          const hi: number[] = [];
          let least = 0;
          let most = 0;
          for (let r = 0; r < n; r++) {
            let a = 9;
            let b = 0;
            for (const s of can[r]) {
              const v = add(r, s, c);
              if (v < a) a = v;
              if (v > b) b = v;
            }
            lo.push(a);
            hi.push(b);
            least += a;
            most += b;
          }
          const want = f.cols[c];
          if (want < least || want > most) return false;
          for (let r = 0; r < n; r++) {
            if (lo[r] === hi[r]) continue;
            const keep = want - (least - lo[r]) >= hi[r];
            const skip = want - (most - hi[r]) <= lo[r];
            if (keep && skip) continue;
            can[r] = can[r].filter((s) => add(r, s, c) > 0 === keep);
            changed = true;
          }
        }
      }
      return true;
    },
  };
}

export function search(f: Field, limit = 2, most = 400): Solutions<number[]> {
  const d = deducer(f);
  const stack = [d.start()];
  return solutions<number[], [number, Strip]>(
    {
      choices() {
        const can = stack[stack.length - 1];
        if (!d.narrow(can)) return [];
        let pick = -1;
        for (let r = 0; r < f.size; r++)
          if (can[r].length > 1 && (pick < 0 || can[r].length < can[pick].length)) pick = r;
        return pick < 0 ? null : can[pick].map((s): [number, Strip] => [pick, s]);
      },
      play([r, s]) {
        const can = stack[stack.length - 1].slice();
        can[r] = [s];
        stack.push(can);
      },
      undo: () => void stack.pop(),
      answer() {
        const out = f.nums.map(() => 0);
        stack[stack.length - 1].forEach((list, r) => {
          out[r * f.size] = list[0].code;
        });
        return out;
      },
    },
    limit,
    most,
  );
}

/** The row a hint fills: one the player could settle next. */
export function next(f: Field & { cells: number[]; solution: number[] }): number {
  const d = deducer(f);
  const can = d.start().map((list, r) => {
    const c = f.cells[r * f.size];
    return c ? list.filter((s) => s.code === c) : list;
  });
  d.narrow(can);
  let pick = -1;
  for (let r = 0; r < f.size; r++) {
    if (f.cells[r * f.size]) continue;
    if (pick < 0 || can[r].length < can[pick].length) pick = r;
  }
  return pick < 0 ? -1 : pick * f.size;
}
