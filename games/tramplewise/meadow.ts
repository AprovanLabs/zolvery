// A meadow crossed by animals walking home. Each takes the easiest way, and
// grass someone has walked through is easier for those who follow.
import { type FloodBoard, type GridShape, grid, ORTHO, routes } from 'zolvery';

/** What a step costs in tall grass and on a worn path. */
export const GRASS = 2;
export const PATH = 1;

export const MOST_ANIMALS = 6;
export const MOST_SIDE = 10;

export interface Meadow {
  rows: number;
  cols: number;
  /** One character per square, row by row: `.` grass, `~` pond, `#` rock. */
  land: string;
  /** Where each animal waits. */
  starts: number[];
  /** Where each animal lives. */
  homes: number[];
  /** The most grass that can be left standing. */
  best: number;
}

export type Ground = Pick<Meadow, 'rows' | 'cols' | 'land' | 'starts' | 'homes'>;

interface Shape {
  g: GridShape;
  /** Neighbors in the order of `ORTHO`, -1 off the board. */
  near: Int16Array;
  board: FloodBoard;
}
const shapes = new Map<number, Shape>();

function shapeOf(rows: number, cols: number): Shape {
  const key = rows * 100 + cols;
  let s = shapes.get(key);
  if (!s) {
    const g = grid(rows, cols);
    const near = new Int16Array(g.size * 4);
    const list = g.cells.map((i) => {
      ORTHO.forEach((d, k) => {
        near[i * 4 + k] = g.step(i, d);
      });
      return g.neighbors(i);
    });
    s = { g, near, board: { size: g.size, neighbors: (i) => list[i] } };
    shapes.set(key, s);
  }
  return s;
}

export const gridOf = (m: Pick<Meadow, 'rows' | 'cols'>) => shapeOf(m.rows, m.cols).g;

/** Squares that hold grass at the start. */
export function grassOf(m: Ground): number {
  let n = -m.starts.length - m.homes.length;
  for (let i = 0; i < m.land.length; i++) if (m.land[i] === '.') n++;
  return n;
}

// Each fresh square adds a little, far less than one whole step, so that of
// equally easy ways an animal takes the one that flattens less grass.
const STEP = 1000;

/** The meadow partway through: `cells` holds 1 where grass is worn, and `sent` a bit per animal gone home. */
export interface Worn {
  cells: Uint8Array;
  sent: number;
}
const copy = (w: Worn): Worn => ({ cells: w.cells.slice(), sent: w.sent });

/** Walks animals over one meadow, remembering every way found. */
export class Field {
  readonly m: Ground;
  /** 1 where nobody may walk through. */
  private shut: Uint8Array;
  private shape: Shape;
  private known = new Map<string, (number[] | null)[]>();

  constructor(m: Ground) {
    this.m = m;
    this.shape = shapeOf(m.rows, m.cols);
    this.shut = new Uint8Array(this.shape.g.size);
    for (let i = 0; i < m.land.length; i++) if (m.land[i] !== '.') this.shut[i] = 1;
    for (const h of m.homes) this.shut[h] = 1;
  }

  /** The worn ground before anyone walks: where the animals wait. */
  fresh(): Worn {
    const cells = new Uint8Array(this.shape.g.size);
    for (const i of this.m.starts) cells[i] = 1;
    for (const i of this.m.homes) cells[i] = 1;
    return { cells, sent: 0 };
  }

  /** Whether every animal has a way home, even with all the others waiting. */
  open(): boolean {
    const worn = this.fresh();
    return this.m.starts.every((_, a) => this.way(worn, a) !== null);
  }

  /**
   * The way animal `a` walks home over `worn`, both ends included, or null.
   * It goes around animals still waiting.
   */
  way(worn: Worn, a: number, key?: string): number[] | null {
    const k = key ?? keyOf(worn);
    let ways = this.known.get(k);
    if (!ways) {
      if (this.known.size > 4000) this.known.clear();
      ways = [];
      this.known.set(k, ways);
    }
    if (ways[a] === undefined) ways[a] = this.find(worn, a);
    return ways[a];
  }

  private find({ cells, sent }: Worn, a: number): number[] | null {
    const from = this.m.starts[a];
    const to = this.m.homes[a];
    const shut = this.shut.slice();
    this.m.starts.forEach((i, b) => {
      if (b !== a && !(sent & (1 << b))) shut[i] = 1;
    });
    const { near, board } = this.shape;
    const cost = (i: number) => (cells[i] ? PATH * STEP : GRASS * STEP + 1);
    const { steps } = routes(board, from, {
      open: (i) => !shut[i] || i === to,
      cost,
    });
    if (steps[to] < 0) return null;

    // Of equally easy ways, take the one with the fewest turns. Work back
    // from home: `turns[i * 4 + d]` counts the turns left after entering `i` going `d`.
    const size = board.size;
    const turns = new Int16Array(size * 4).fill(999);
    const next = new Int8Array(size * 4).fill(-1);
    const on = (i: number, d: number) => {
      const j = near[i * 4 + d];
      return j >= 0 && steps[j] === steps[i] + cost(j) && i !== to ? j : -1;
    };
    const order: number[] = [to];
    const seen = new Uint8Array(size);
    seen[to] = 1;
    for (let q = 0; q < order.length; q++) {
      const j = order[q];
      for (let d = 0; d < 4; d++) {
        const i = near[j * 4 + d];
        if (i < 0 || seen[i] || steps[i] < 0 || steps[i] + cost(j) !== steps[j]) continue;
        seen[i] = 1;
        order.push(i);
      }
    }
    order.sort((x, y) => steps[y] - steps[x]);
    for (let d = 0; d < 4; d++) turns[to * 4 + d] = 0;
    for (const i of order) {
      if (i === to) continue;
      for (let d = 0; d < 4; d++) {
        let low = 999;
        let pick = -1;
        for (let e = 0; e < 4; e++) {
          const j = on(i, e);
          if (j < 0) continue;
          const t = turns[j * 4 + e] + (e === d || i === from ? 0 : 1);
          if (t < low) {
            low = t;
            pick = e;
          }
        }
        turns[i * 4 + d] = low;
        next[i * 4 + d] = pick;
      }
    }
    const way = [from];
    let d = 0;
    for (let i = from; i !== to; ) {
      d = next[i * 4 + d];
      i = near[i * 4 + d];
      way.push(i);
    }
    return way;
  }

  /** Sends animal `a` home along `way`, flattening its grass, and returns how many squares that took. */
  wear(worn: Worn, a: number, way: readonly number[]): number {
    let n = 0;
    worn.sent |= 1 << a;
    for (const i of way)
      if (!worn.cells[i]) {
        worn.cells[i] = 1;
        n++;
      }
    return n;
  }
}

export function keyOf({ cells, sent }: Worn): string {
  let k = String.fromCharCode(sent + 256);
  for (let i = 0; i < cells.length; i += 12) {
    let v = 0;
    for (let b = 0; b < 12 && i + b < cells.length; b++) v = (v << 1) | cells[i + b];
    k += String.fromCharCode(v + 256);
  }
  return k;
}

export interface Walked {
  /** The way each animal sent so far took, in the order sent. */
  ways: number[][];
  worn: Worn;
  /** Squares of grass still standing. */
  left: number;
}

/** The meadow after animals walk home in `order`. */
export function walk(m: Ground, order: readonly number[], field = new Field(m)): Walked {
  const worn = field.fresh();
  const ways: number[][] = [];
  let left = grassOf(m);
  for (const a of order) {
    const way = field.way(worn, a) ?? [];
    left -= field.wear(worn, a, way);
    ways.push(way);
  }
  return { ways, worn, left };
}

export interface Search {
  /** The fewest squares flattened after `order`, and the animals to send for it. */
  least: number;
  rest: number[];
}

/**
 * Tries every order of the animals still waiting. `each` hears how many
 * squares each whole order flattens, with how many orders share that outcome.
 */
export function search(
  field: Field,
  order: readonly number[] = [],
  each?: (used: number, first: number, count: number) => void,
): Search {
  const n = field.m.starts.length;
  const worn = field.fresh();
  let used = 0;
  for (const a of order) used += field.wear(worn, a, field.way(worn, a)!);
  const memo = new Map<string, Search>();
  const go = (w: Worn): Search => {
    const key = keyOf(w);
    const hit = memo.get(key);
    if (hit) return hit;
    let out: Search = { least: Infinity, rest: [] };
    for (let a = 0; a < n; a++) {
      if (w.sent & (1 << a)) continue;
      const w2 = copy(w);
      const u = field.wear(w2, a, field.way(w2, a, key)!);
      const after = go(w2);
      if (u + after.least < out.least) out = { least: u + after.least, rest: [a, ...after.rest] };
    }
    if (out.least === Infinity) out = { least: 0, rest: [] };
    memo.set(key, out);
    return out;
  };
  if (each) {
    // Counts the orders that lead to each outcome.
    const tally = new Map<string, Map<number, number>>();
    const all = (w: Worn): Map<number, number> => {
      const key = keyOf(w);
      const hit = tally.get(key);
      if (hit) return hit;
      const out = new Map<number, number>();
      for (let a = 0; a < n; a++) {
        if (w.sent & (1 << a)) continue;
        const w2 = copy(w);
        const u = field.wear(w2, a, field.way(w2, a, key)!);
        for (const [v, c] of all(w2)) out.set(u + v, (out.get(u + v) ?? 0) + c);
      }
      if (!out.size) out.set(0, 1);
      tally.set(key, out);
      return out;
    };
    for (let a = 0; a < n; a++) {
      if (worn.sent & (1 << a)) continue;
      const w2 = copy(worn);
      const u = field.wear(w2, a, field.way(w2, a)!);
      for (const [v, c] of all(w2)) each(used + u + v, a, c);
    }
  }
  const r = go(worn);
  return { least: used + r.least, rest: r.rest };
}

/** Sends whichever animal flattens the least grass next, or the most with `longest`. */
export function hasty(field: Field, longest = false, order: readonly number[] = []): number[] {
  const { worn } = walk(field.m, order, field);
  const out = order.slice();
  const n = field.m.starts.length;
  while (out.length < n) {
    let pick = -1;
    let low = Infinity;
    for (let a = 0; a < n; a++) {
      if (out.includes(a)) continue;
      const u = field.way(worn, a)!.filter((i) => !worn.cells[i]).length;
      const v = longest ? -u : u;
      if (v < low) [pick, low] = [a, v];
    }
    field.wear(worn, pick, field.way(worn, pick)!);
    out.push(pick);
  }
  return out;
}

// Stored meadows: rows split by `/`, with `a`–`f` for animals and `A`–`F` for
// their homes, then a best order as digits from 1.

const LOWER = 'abcdef';

export function write(m: Ground, order: readonly number[]): string {
  const cells = [...m.land];
  m.starts.forEach((i, a) => {
    cells[i] = LOWER[a];
  });
  m.homes.forEach((i, a) => {
    cells[i] = LOWER[a].toUpperCase();
  });
  const lines: string[] = [];
  for (let r = 0; r < m.rows; r++) lines.push(cells.slice(r * m.cols, (r + 1) * m.cols).join(''));
  return `${lines.join('/')} ${order.map((a) => a + 1).join('')}`;
}

export function read(text: string): Meadow & { order: number[] } {
  const hit = /^([.~#a-fA-F/]+) ([1-6]+)$/.exec(text);
  if (!hit)
    throw new Error(
      'A meadow is rows split by /, with . grass, ~ pond, # rock, a–f animals, A–F homes, then a best order such as 3142',
    );
  const lines = hit[1].split('/');
  const rows = lines.length;
  const cols = lines[0].length;
  if (rows < 4 || cols < 4 || rows > MOST_SIDE || cols > MOST_SIDE)
    throw new Error(`A meadow is 4 to ${MOST_SIDE} squares on each side`);
  if (lines.some((l) => l.length !== cols)) throw new Error('Every row needs the same length');
  const order = [...hit[2]].map((c) => Number(c) - 1);
  const n = order.length;
  if (n < 2 || new Set(order).size !== n || order.some((a) => a >= n))
    throw new Error('The order names each animal once, and there are at least two');
  const cells = lines.join('');
  const starts: number[] = [];
  const homes: number[] = [];
  for (let a = 0; a < MOST_ANIMALS; a++) {
    for (const [c, list] of [
      [LOWER[a], starts],
      [LOWER[a].toUpperCase(), homes],
    ] as const) {
      const i = cells.indexOf(c);
      if (a >= n ? i >= 0 : i < 0 || cells.indexOf(c, i + 1) >= 0)
        throw new Error(`Give each of the ${n} animals one place and one home`);
      if (a < n) list.push(i);
    }
  }
  const land = cells.replace(/[a-fA-F]/g, '.');
  const m = { rows, cols, land, starts, homes };
  const field = new Field(m);
  if (!field.open())
    throw new Error('Every animal needs a way home past the others that are waiting');
  return { ...m, best: walk(m, order, field).left, order };
}

// The order read with a meadow, kept beside it so the view never shows it.
const known = new WeakMap<Meadow, number[]>();

/** Reads meadows and finds their best orders in a bank of solved ones. */
export function solver(bank: string) {
  return {
    read(text: string): Meadow {
      const { order, ...m } = read(text);
      known.set(m, order);
      return m;
    },
    solve(m: Meadow): number[] {
      const order = known.get(m);
      if (order) return order;
      const key = write(m, []);
      const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
      if (at || bank.startsWith(key)) {
        const end = bank.indexOf('\n', at);
        return read(bank.slice(at, end < 0 ? undefined : end)).order;
      }
      return hasty(new Field(m));
    },
  };
}

/** The most animals left waiting for which a hint searches every order. */
const LOOKAHEAD = 4;

/** The steps after a hint: one more animal on a best way, going back only when needed. */
export function hint(m: Meadow, steps: readonly number[], solution: readonly number[]): number[] {
  const field = new Field(m);
  const grass = grassOf(m);
  let same = 0;
  while (same < steps.length && steps[same] === solution[same]) same++;
  if (same < steps.length)
    for (let k = Math.min(steps.length, m.starts.length - 1); k > same; k--) {
      if (m.starts.length - k > LOOKAHEAD) break;
      const kept = steps.slice(0, k);
      const r = search(field, kept);
      if (grass - r.least >= m.best) return [...kept, r.rest[0]];
    }
  return solution.slice(0, same + 1);
}
