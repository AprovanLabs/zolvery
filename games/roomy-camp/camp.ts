// Rules and solver for Roomy Camp. A camp is written as its solved board, one
// character per square: '.' for open ground, 'T' for a tree, and 'A' for a tent.
// Players see only the trees and how many tents each row and column holds.
import { ALL_DIRS, type GridShape, grid, type Solutions, solutions } from 'zolvery';

export const CROSS = 1;
export const TENT = 2;

export interface Camp {
  size: number;
  trees: number[];
  /** Tents in each row. */
  rows: number[];
  /** Tents in each column. */
  cols: number[];
}

interface Shape extends GridShape {
  side: number[][];
  around: number[][];
  lines: number[][];
}

const shapes = new Map<number, Shape>();
export function shapeOf(n: number): Shape {
  let g = shapes.get(n);
  if (!g) {
    const base = grid(n);
    const lines: number[][] = [];
    for (let r = 0; r < n; r++) lines.push(base.cells.filter((i) => base.row(i) === r));
    for (let c = 0; c < n; c++) lines.push(base.cells.filter((i) => base.col(i) === c));
    g = {
      ...base,
      side: base.fill((i) => base.neighbors(i)),
      around: base.fill((i) => base.neighbors(i, ALL_DIRS)),
      lines,
    };
    shapes.set(n, g);
  }
  return g;
}

const zeros = (n: number) => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(0);
  return out;
};

/** Keeps tents off the trees. */
export function write(cells: number[], i: number, value: number, camp: Camp) {
  if (camp.trees.indexOf(i) < 0) cells[i] = value;
}

export function read(text: string): Camp {
  const size = Math.round(Math.sqrt(text.length));
  if (size * size !== text.length || size < 4 || size > 10 || !/^[.TA]+$/.test(text)) {
    throw new Error('A camp is a square of 4 to 10 using . T and A');
  }
  const g = shapeOf(size);
  const camp: Camp = { size, trees: [], rows: zeros(size), cols: zeros(size) };
  const tents: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === 'T') camp.trees.push(i);
    if (text[i] === 'A') {
      tents.push(i);
      camp.rows[g.row(i)]++;
      camp.cols[g.col(i)]++;
    }
  }
  if (!tents.length || tents.length !== camp.trees.length) {
    throw new Error('A camp needs one tent for each tree');
  }
  for (const t of tents) {
    if (g.around[t].some((j) => text[j] === 'A')) throw new Error('Tents may not touch');
  }
  if (pairs(camp, tents) < tents.length) throw new Error('Each tent needs its own tree beside it');
  return camp;
}

/** How many of these tents can have a tree of their own. */
export function pairs({ size, trees }: Camp, tents: readonly number[]): number {
  const g = shapeOf(size);
  // -2 is no tent, -1 a free tent, otherwise the tree it belongs to.
  const owner = g.fill(-2);
  for (const t of tents) owner[t] = -1;
  let seen = g.fill(false);
  const claim = (tree: number): boolean => {
    for (const t of g.side[tree]) {
      if (owner[t] === -2 || seen[t]) continue;
      seen[t] = true;
      if (owner[t] < 0 || claim(owner[t])) {
        owner[t] = tree;
        return true;
      }
    }
    return false;
  };
  let n = 0;
  for (const tree of trees) {
    const free = g.side[tree].find((t) => owner[t] === -1);
    if (free !== undefined) {
      owner[free] = tree;
      n++;
      continue;
    }
    seen = g.fill(false);
    if (claim(tree)) n++;
  }
  return n;
}

export const tentsOf = (cells: readonly number[]) => {
  const out: number[] = [];
  for (let i = 0; i < cells.length; i++) if (cells[i] === TENT) out.push(i);
  return out;
};

export function counts({ size }: Camp, cells: readonly number[]) {
  const g = shapeOf(size);
  const rows = zeros(size);
  const cols = zeros(size);
  for (const i of tentsOf(cells)) {
    rows[g.row(i)]++;
    cols[g.col(i)]++;
  }
  return { rows, cols };
}

/** Tents that break a rule, and what is wrong. */
export function faults(c: Camp, cells: readonly number[]): { bad: number[]; why: string } {
  const g = shapeOf(c.size);
  const isTree = g.fill(false);
  for (const t of c.trees) isTree[t] = true;
  const tents = tentsOf(cells);
  const bad = new Set<number>();
  let why = '';
  const fault = (list: number[], text: string) => {
    for (const i of list) bad.add(i);
    if (list.length) why ||= text;
  };
  fault(
    tents.filter((i) => g.around[i].some((j) => cells[j] === TENT)),
    'Tents may not touch, even at a corner.',
  );
  fault(
    tents.filter((i) => !g.side[i].some((j) => isTree[j])),
    'Each tent must share a side with a tree.',
  );
  const { rows, cols } = counts(c, cells);
  fault(
    tents.filter((i) => rows[g.row(i)] > c.rows[g.row(i)]),
    'That row has too many tents.',
  );
  fault(
    tents.filter((i) => cols[g.col(i)] > c.cols[g.col(i)]),
    'That column has too many tents.',
  );
  if (!why && pairs(c, tents) < tents.length) {
    fault(
      tents.filter((i) =>
        g.side[i].some((t) => isTree[t] && g.side[t].some((j) => j !== i && cells[j] === TENT)),
      ),
      'Each tree gets only one tent.',
    );
  }
  return { bad: [...bad], why };
}

// What a solver knows about a square.
export const OPEN = 0;
export const YES = 1;
export const NO = 2;

export interface Deducer {
  start(): number[];
  put(s: number[], i: number): void;
  /** Marks what follows for certain. False when the board is impossible. */
  settle(s: number[]): boolean;
  /** How many squares are still undecided. */
  left(s: number[]): number;
  /** The places each tree's tent could go. */
  near: number[][];
}

/** Reasons about a camp the way a person does. `deep` adds harder steps. */
export function deducer(c: Camp, deep = true): Deducer {
  const { size, trees } = c;
  const g = shapeOf(size);
  const isTree = g.fill(false);
  for (const t of trees) isTree[t] = true;
  const near = trees.map((t) => g.side[t].filter((j) => !isTree[j]));
  const cand: number[] = [];
  const beside = g.fill<number[]>(() => []);
  near.forEach((list, k) => {
    for (const j of list) {
      if (!beside[j].length) cand.push(j);
      beside[j].push(k);
    }
  });
  const around = g.fill<number[]>((i) => g.around[i].filter((j) => beside[j].length > 0));
  const lines = g.lines.map((l, k) => ({
    cells: l.filter((i) => beside[i].length > 0),
    want: k < size ? c.rows[k] : c.cols[k - size],
    step: k < size ? 1 : size,
  }));

  const put = (s: number[], i: number) => {
    s[i] = YES;
    for (const j of around[i]) s[j] = NO;
  };
  const owned = (s: number[], i: number) => s[i] === YES && beside[i].length === 1;

  const settle = (s: number[]) => {
    let changed = true;
    const yes = (i: number) => {
      put(s, i);
      changed = true;
    };
    const no = (i: number) => {
      s[i] = NO;
      changed = true;
    };
    while (changed) {
      changed = false;
      for (const { cells, want, step } of lines) {
        let need = want;
        let open = 0;
        // The most tents that still fit, taking the first of each run.
        let fit = 0;
        let last = -99;
        for (const i of cells) {
          if (s[i] === YES) need--;
          else if (s[i] === OPEN) {
            open++;
            if (i - last !== step) {
              fit++;
              last = i;
            }
          }
        }
        if (need < 0 || need > fit) return false;
        if (!open) continue;
        if (need === 0) {
          for (const i of cells) if (s[i] === OPEN) no(i);
        } else if (need === open) {
          for (const i of cells) if (s[i] === OPEN) yes(i);
        } else if (deep && need === fit) {
          // Runs of odd length fill from their ends.
          for (let a = 0; a < cells.length; a++) {
            if (s[cells[a]] !== OPEN) continue;
            let b = a;
            while (
              b + 1 < cells.length &&
              s[cells[b + 1]] === OPEN &&
              cells[b + 1] - cells[b] === step
            )
              b++;
            if ((b - a) % 2 === 0) for (let k = a; k <= b; k += 2) yes(cells[k]);
            a = b;
          }
        }
      }
      for (const list of near) {
        let open = 0;
        let only = -1;
        let taken = false;
        let mine = false;
        for (const i of list) {
          if (s[i] === OPEN) {
            open++;
            only = i;
          } else if (s[i] === YES) {
            taken = true;
            if (beside[i].length === 1) mine = true;
          }
        }
        if (!taken) {
          if (!open) return false;
          if (open === 1) yes(only);
          else if (deep) {
            // A square that touches every place this tree's tent could go stays empty.
            for (const j of around[only]) {
              if (s[j] !== OPEN || list.indexOf(j) >= 0) continue;
              let all = true;
              for (const i of list) if (s[i] === OPEN && g.distance(i, j) > 1) all = false;
              if (all) no(j);
            }
          }
        } else if (open && mine) {
          // Other squares beside this tree may still serve another tree.
          for (const i of list) {
            if (s[i] !== OPEN) continue;
            if (
              beside[i].length === 1 ||
              (deep && beside[i].every((k) => near[k].some((j) => owned(s, j))))
            )
              no(i);
          }
        }
      }
    }
    return true;
  };

  return {
    near,
    put,
    settle,
    start() {
      const s = g.fill(NO);
      for (const i of cand) s[i] = OPEN;
      return s;
    },
    left(s) {
      let n = 0;
      for (const i of cand) if (s[i] === OPEN) n++;
      return n;
    },
  };
}

/** Looks for ways to place the tents, as one value per square. */
export function search(c: Camp, limit = 2, most = 300): Solutions<number[]> {
  const d = deducer(c);
  const stack = [d.start()];
  const answer = () => stack[stack.length - 1].map((v) => (v === YES ? TENT : 0));
  return solutions<number[], number>(
    {
      choices() {
        const s = stack[stack.length - 1];
        if (!d.settle(s)) return [];
        let pick = -1;
        let fewest = 9;
        for (const list of d.near) {
          let open = 0;
          let first = -1;
          let taken = false;
          for (const j of list) {
            if (s[j] === YES) taken = true;
            else if (s[j] === OPEN) {
              open++;
              if (first < 0) first = j;
            }
          }
          if (open && !taken && open < fewest) {
            fewest = open;
            pick = first;
          }
        }
        if (pick < 0) pick = s.indexOf(OPEN);
        // Choices are shifted by one so that ruling out square 0 has its own code.
        if (pick >= 0) return [pick + 1, -(pick + 1)];
        return pairs(c, tentsOf(answer())) === c.trees.length ? null : [];
      },
      play(choice) {
        const s = stack[stack.length - 1].slice();
        if (choice > 0) d.put(s, choice - 1);
        else s[-choice - 1] = NO;
        stack.push(s);
      },
      undo: () => void stack.pop(),
      answer,
    },
    limit,
    most,
  );
}

/** The tent a hint places: one the player could work out next. */
export function next(s: Camp & { cells: number[]; solution: number[] }): number {
  for (const deep of [false, true]) {
    const d = deducer(s, deep);
    const known = d.start();
    for (const i of tentsOf(s.cells)) d.put(known, i);
    d.settle(known);
    const i = known.findIndex((v, k) => v === YES && !s.cells[k] && s.solution[k] === TENT);
    if (i >= 0) return i;
  }
  return -1;
}
