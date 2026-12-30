// Rules and solver for Parcel Miles. A town is written one character per
// square: '.' for open ground, '?' for a house without a number, and 0-9 then
// a-z for a house with that number. A house's value is 1 + the ORTHO index of
// the way it sends its parcel.
import { type GridShape, grid, ORTHO, type Solutions, solutions } from 'zolvery';

export interface Town {
  size: number;
  /** The square of each house. */
  houses: number[];
  /** The total distance of parcels each house receives, or -1 when unknown. */
  clues: number[];
}

export interface Route {
  /** The house it reaches. */
  to: number;
  far: number;
  /** Index into ORTHO. */
  dir: number;
}

export const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

const shapes = new Map<number, GridShape>();
export function shapeOf(n: number): GridShape {
  let g = shapes.get(n);
  if (!g) {
    g = grid(n);
    shapes.set(n, g);
  }
  return g;
}

export function read(text: string): Town {
  const size = Math.round(Math.sqrt(text.length));
  if (size * size !== text.length || size < 3 || size > 9 || !/^[.?0-9a-z]+$/.test(text)) {
    throw new Error('A town is a square of 3 to 9 using . ? and numbers');
  }
  const town: Town = { size, houses: [], clues: [] };
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '.') continue;
    town.houses.push(i);
    town.clues.push(DIGITS.indexOf(text[i]));
  }
  if (town.houses.length < 2 || town.houses.length > 20)
    throw new Error('A town has 2 to 20 houses');
  return town;
}

/** The routes out of each house. */
export function routes({ size, houses }: Town): Route[][] {
  const g = shapeOf(size);
  const at = g.fill(-1);
  houses.forEach((c, h) => {
    at[c] = h;
  });
  return houses.map((c) => {
    const out: Route[] = [];
    for (let dir = 0; dir < 4; dir++) {
      let far = 1;
      for (let i = g.step(c, ORTHO[dir]); i >= 0; i = g.step(i, ORTHO[dir]), far++) {
        if (at[i] >= 0) {
          out.push({ to: at[i], far, dir });
          break;
        }
      }
    }
    return out;
  });
}

export const routeOf = (all: Route[][], h: number, value: number): Route | undefined =>
  value ? all[h].find((r) => r.dir === value - 1) : undefined;

/** Keeps parcels on real routes. */
export function write(cells: number[], i: number, value: number, town: Town) {
  const h = town.houses.indexOf(i);
  if (h < 0) return;
  if (value && !routeOf(routes(town), h, value)) return;
  cells[i] = value;
}

/** Total distance received by each house. */
export function received(town: Town, all: Route[][], cells: readonly number[]): number[] {
  const got = all.map(() => 0);
  town.houses.forEach((c, h) => {
    const r = routeOf(all, h, cells[c]);
    if (r) got[r.to] += r.far;
  });
  return got;
}

// Deduction. `can[h]` holds a bit per direction house h may still send.

export interface Deducer {
  start(): number[];
  /** Narrows `can` in place. False on a contradiction. */
  narrow(can: number[]): boolean;
}

const single = (m: number) => (m & (m - 1)) === 0;

export function deducer(town: Town, all = routes(town)): Deducer {
  const { clues } = town;
  const into: { from: number; far: number; bit: number }[][] = all.map(() => []);
  all.forEach((list, from) => {
    for (const r of list) into[r.to].push({ from, far: r.far, bit: 1 << r.dir });
  });
  return {
    start: () => all.map((list) => list.reduce((m, r) => m | (1 << r.dir), 0)),
    narrow(can) {
      for (let changed = true; changed; ) {
        changed = false;
        for (let h = 0; h < can.length; h++) {
          if (!can[h]) return false;
          if (clues[h] < 0) continue;
          const list = into[h];
          // For each sender, whether some fitting mix includes or leaves it out.
          let used = 0;
          let skipped = 0;
          let any = false;
          for (let mix = 0; mix < 1 << list.length; mix++) {
            let sum = 0;
            let ok = true;
            for (let k = 0; k < list.length && ok; k++) {
              const r = list[k];
              const m = can[r.from];
              if (mix & (1 << k)) {
                if (m & r.bit) sum += r.far;
                else ok = false;
              } else if (m === r.bit) ok = false;
            }
            if (ok && sum === clues[h]) {
              any = true;
              used |= mix;
              skipped |= ~mix;
            }
          }
          if (!any) return false;
          for (let k = 0; k < list.length; k++) {
            const r = list[k];
            const m = can[r.from];
            const next = !(used & (1 << k)) ? m & ~r.bit : !(skipped & (1 << k)) ? r.bit : m;
            if (next !== m) {
              can[r.from] = next;
              changed = true;
            }
          }
        }
      }
      return true;
    },
  };
}

export const undecided = (can: readonly number[]) => can.filter((m) => !single(m)).length;

/** Looks for routings that fit the numbers, as one value per square. */
export function search(town: Town, limit = 2, most = 2000): Solutions<number[]> {
  const all = routes(town);
  const d = deducer(town, all);
  const stack = [d.start()];
  return solutions<number[], [number, number]>(
    {
      choices() {
        const can = stack[stack.length - 1];
        if (!d.narrow(can)) return [];
        const h = can.findIndex((m) => !single(m));
        if (h < 0) return null;
        return all[h].filter((r) => can[h] & (1 << r.dir)).map((r) => [h, 1 << r.dir]);
      },
      play([h, bit]) {
        const can = stack[stack.length - 1].slice();
        can[h] = bit;
        stack.push(can);
      },
      undo: () => void stack.pop(),
      answer() {
        const can = stack[stack.length - 1];
        const out = shapeOf(town.size).fill(0);
        town.houses.forEach((c, h) => {
          out[c] = all[h].find((r) => can[h] === 1 << r.dir)!.dir + 1;
        });
        return out;
      },
    },
    limit,
    most,
  );
}

/** The house a hint fills: one the player could work out next. */
export function next(s: Town & { cells: number[]; solution: number[] }): number {
  const all = routes(s);
  const d = deducer(s, all);
  const can = d.start();
  s.houses.forEach((c, h) => {
    if (s.cells[c]) can[h] = 1 << (s.cells[c] - 1);
  });
  d.narrow(can);
  const h = s.houses.findIndex((c, k) => !s.cells[c] && single(can[k]));
  return h < 0 ? -1 : s.houses[h];
}
