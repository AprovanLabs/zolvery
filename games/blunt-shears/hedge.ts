// A hedge maze crossed in as few steps as possible, with a few snips that
// cut straight through a hedge.
import {
  generate,
  generateMaze,
  type Maze,
  type MazeBoard,
  type Random,
  readMaze,
  type Strength,
  sharedSteps,
} from 'zolvery';

export interface Hedge extends Maze {
  /** How many hedges may be cut. */
  snips: number;
  /** The fewest steps out. */
  par: number;
}

interface Level {
  rows: number;
  cols: number;
  snips: number;
  /** Fewest steps each snip should save. */
  saves: number;
  /** Steps the best way should wind beyond a straight walk. */
  winds: number;
  /** Most hedges that should serve as the first snip of a best way. */
  choices: number;
  /** Whether taking the best snip one at a time should fall short. */
  sly: boolean;
  tries: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: { rows: 6, cols: 6, snips: 1, saves: 5, winds: 4, choices: 3, sly: false, tries: 10 },
  medium: { rows: 8, cols: 7, snips: 2, saves: 3, winds: 6, choices: 3, sly: true, tries: 30 },
  hard: { rows: 10, cols: 8, snips: 2, saves: 4, winds: 10, choices: 2, sly: true, tries: 30 },
};

/** The most steps a walk may take. */
export const LIMIT = 150;

/** For each cell, its neighbors on foot and through a hedge. */
function links(m: MazeBoard) {
  const near: number[][] = [];
  const cut: number[][] = [];
  for (let i = 0; i < m.size; i++) {
    const o = m.neighbors(i);
    near.push(o);
    cut.push(m.grid.neighbors(i).filter((j) => !o.includes(j)));
  }
  return { n: m.size, near, cut };
}
type Links = ReturnType<typeof links>;

/** Steps from `from` to every cell after exactly 0, 1, ... `snips` snips. */
function layers({ n, near, cut }: Links, from: number, snips: number) {
  const total = n * (snips + 1);
  const steps = new Int16Array(total).fill(-1);
  const prev = new Int16Array(total).fill(-1);
  const queue = new Int16Array(total);
  let end = 0;
  queue[end++] = from;
  steps[from] = 0;
  for (let q = 0; q < end; q++) {
    const v = queue[q];
    const i = v % n;
    const base = v - i;
    const d = steps[v] + 1;
    const o = near[i];
    for (let x = 0; x < o.length; x++) {
      const w = base + o[x];
      if (steps[w] >= 0) continue;
      steps[w] = d;
      prev[w] = v;
      queue[end++] = w;
    }
    if (base + n >= total) continue;
    const c = cut[i];
    for (let x = 0; x < c.length; x++) {
      const w = base + n + c[x];
      if (steps[w] >= 0) continue;
      steps[w] = d;
      prev[w] = v;
      queue[end++] = w;
    }
  }
  /** The layer that reaches `i` soonest with at most `k` snips, fewest snips on a tie. */
  const pick = (i: number, k: number) => {
    let v = i;
    for (let l = 1; l <= k; l++) {
      const w = l * n + i;
      if (steps[w] >= 0 && (steps[v] < 0 || steps[w] < steps[v])) v = w;
    }
    return v;
  };
  return {
    at: (i: number, k: number) => steps[k * n + i],
    best(i: number, k = snips) {
      const d = steps[pick(i, k)];
      return d < 0 ? Infinity : d;
    },
    way(i: number, k = snips): number[] | null {
      let v = pick(i, k);
      if (steps[v] < 0) return null;
      const out: number[] = [];
      for (; v >= 0; v = prev[v]) out.push(v % n);
      return out.reverse();
    },
  };
}

/** The cells of a shortest way from `from` to `to` with up to `snips` snips, `from` left out. */
export function shortest(m: MazeBoard, from: number, to: number, snips: number): number[] | null {
  const way = layers(links(m), from, snips).way(to);
  return way?.slice(1) ?? null;
}

export const solve = (h: Maze & { snips: number }) =>
  shortest(readMaze(h), h.start, h.exit, h.snips);

/** The edges cut along a walk. */
export function cuts(m: MazeBoard, start: number, steps: readonly number[]): number[] {
  const out: number[] = [];
  let a = start;
  for (const b of steps) {
    if (m.walled(a, b)) out.push(m.grid.between(a, b));
    a = b;
  }
  return out;
}

let kept: { key: string; m: MazeBoard } | null = null;
/** The maze of `h`, read once for the many steps of one move. */
export function boardOf(h: Maze): MazeBoard {
  const key = `${h.rows}x${h.cols}:${h.walls.join('')}`;
  if (kept?.key !== key) kept = { key, m: readMaze(h) };
  return kept.m;
}

export function problem(h: Hedge, steps: readonly number[], to: unknown): string {
  const m = boardOf(h);
  if (!m.grid.isCell(to)) return 'Choose a square in the maze';
  const here = steps.length ? steps[steps.length - 1] : h.start;
  if (here === h.exit) return 'You are already out';
  if (steps.length >= LIMIT) return 'That walk is too long';
  if (m.grid.between(here, to) < 0) return 'Move one square at a time';
  if (to === h.start || steps.includes(to)) return 'You have been there already';
  if (m.walled(here, to) && cuts(m, h.start, steps).length >= h.snips)
    return 'Your shears have no snips left';
  return '';
}

/** Steps after a hint: on along a best way, through its next snip. */
export function help(h: Hedge, steps: readonly number[], solution: readonly number[]): number[] {
  const m = boardOf(h);
  let keep = sharedSteps(steps, solution);
  let rest = solution.slice(keep);
  // Carry on from here when that is still as short as it gets.
  if (keep < steps.length && steps.length < solution.length) {
    const left = h.snips - cuts(m, h.start, steps).length;
    const way = shortest(m, steps[steps.length - 1], h.exit, left);
    if (way && steps.length + way.length <= solution.length) {
      keep = steps.length;
      rest = way;
    }
  }
  let a = keep ? steps[keep - 1] : h.start;
  let take = 0;
  while (take < rest.length) {
    const b = rest[take++];
    if (m.walled(a, b)) break;
    a = b;
  }
  return steps.slice(0, keep).concat(rest.slice(0, take));
}

/** Steps taken by a player who picks the single best snip, then the next. */
function greedy(from: Links, start: number, exit: number, snips: number): number {
  const L = { n: from.n, near: from.near.slice(), cut: from.cut.slice() };
  let length = 0;
  for (let k = 0; k < snips; k++) {
    const way = layers(L, start, 1).way(exit)!;
    length = way.length - 1;
    for (let x = 1; x < way.length; x++) {
      const a = way[x - 1];
      const b = way[x];
      if (!L.cut[a].includes(b)) continue;
      L.cut[a] = L.cut[a].filter((j) => j !== b);
      L.cut[b] = L.cut[b].filter((j) => j !== a);
      L.near[a] = L.near[a].concat(b);
      L.near[b] = L.near[b].concat(a);
    }
  }
  return length;
}

interface Try {
  hedge: Hedge;
  score: number;
}

function attempt(random: Random, L: Level): Try {
  const { rows, cols, snips } = L;
  const start = (rows - 1) * cols + random.int(0, cols - 1);
  const maze = generateMaze(random, { rows, cols, start, winding: 1 });
  const m = readMaze(maze);
  const g = m.grid;
  const all = links(m);
  const ahead = layers(all, start, snips);

  // The way out lies in the top rows, where every snip earns its keep.
  let exit = maze.exit;
  let top = -Infinity;
  for (let i = 0; i < 2 * cols; i++) {
    const par = ahead.best(i);
    let least = Infinity;
    for (let k = 1; k <= snips; k++)
      least = Math.min(least, ahead.best(i, k - 1) - ahead.best(i, k));
    const winds = par - (g.row(start) - g.row(i)) - Math.abs(g.col(start) - g.col(i));
    const s =
      Math.min(least, L.saves) * 6 +
      Math.min(Math.max(0, least - L.saves), 3) +
      Math.min(winds, L.winds) * 6 +
      Math.min(Math.max(0, winds - L.winds), 4) * 2 +
      Math.min(par, rows + L.winds) * 3 +
      random.next() * 2;
    if (s > top) {
      top = s;
      exit = i;
    }
  }
  const par = ahead.best(exit);
  let score = top;

  // Snips spread along a way that turns read better than one straight cut.
  const way = ahead.way(exit)!;
  let last = -9;
  let turns = 0;
  for (let x = 1; x < way.length; x++) {
    if (x > 1 && way[x] - way[x - 1] !== way[x - 1] - way[x - 2]) turns++;
    if (!all.cut[way[x - 1]].includes(way[x])) continue;
    if (x - last < 3) score -= 12;
    if (x === 1 || x === way.length - 1) score -= 10;
    last = x;
  }
  score += Math.min(turns, 8) * 3;

  // Few hedges should serve as the first snip of a shortest way.
  const back = layers(all, exit, snips - 1);
  let choices = 0;
  for (let i = 0; i < g.size; i++)
    for (const j of all.cut[i]) if (ahead.at(i, 0) + 1 + back.best(j) === par) choices++;
  score -= Math.max(0, choices - L.choices) * 3;

  if (L.sly) {
    const lost = greedy(all, start, exit, snips) - par;
    if (lost > 0) score += 8 + Math.min(lost, 4) * 2;
  }
  return { hedge: { ...maze, exit, snips, par }, score };
}

export function makeHedge(level: Strength, random: Random): Hedge {
  const L = LEVELS[level] ?? LEVELS.medium;
  return generate<Try>(random, {
    make: (r) => attempt(r, L),
    score: (t) => t.score,
    tries: L.tries,
    fallback: () => attempt(random, L),
  }).hedge;
}
