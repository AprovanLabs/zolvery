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
  /** How much passages lean across the way up. */
  grain: number;
  /** Fewest steps each snip should save. */
  saves: number;
  /** Steps the best way should wind beyond a straight walk. */
  winds: number;
  /** Turns the best way should take. */
  turns: number;
  /** Most hedges that should serve as the first snip of a best way. */
  choices: number;
  /** How much it matters that the obvious snips fall short. */
  sly: number;
  /** Mazes looked over, and how many of the most promising are studied. */
  tries: number;
  study: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: {
    rows: 8,
    cols: 7,
    snips: 1,
    grain: 0,
    saves: 6,
    winds: 6,
    turns: 6,
    choices: 3,
    sly: 0,
    tries: 20,
    study: 6,
  },
  medium: {
    rows: 11,
    cols: 9,
    snips: 2,
    grain: 0.15,
    saves: 4,
    winds: 10,
    turns: 12,
    choices: 2,
    sly: 1,
    tries: 36,
    study: 12,
  },
  hard: {
    rows: 13,
    cols: 10,
    snips: 3,
    grain: 0.4,
    saves: 2,
    winds: 12,
    turns: 14,
    choices: 2,
    sly: 1.5,
    tries: 30,
    study: 10,
  },
};

/** The most steps a walk may take. */
export const LIMIT = 180;

/** For each cell, its neighbors on foot and through a hedge. */
function links(m: MazeBoard) {
  const near: number[][] = [];
  const cut: number[][] = [];
  for (let i = 0; i < m.size; i++) {
    const o = m.neighbors(i);
    const c: number[] = [];
    for (const j of m.grid.neighbors(i)) if (!o.includes(j)) c.push(j);
    near.push(o);
    cut.push(c);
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
  all: Links;
  ahead: ReturnType<typeof layers>;
}

/** Steps between two cells with no hedges in the way. */
const apart = (cols: number, a: number, b: number) =>
  Math.abs(Math.floor(a / cols) - Math.floor(b / cols)) + Math.abs((a % cols) - (b % cols));

/** Carves a maze and picks the gate that makes the best puzzle of it. */
function attempt(random: Random, L: Level): Try {
  const { rows, cols, snips, grain } = L;
  const start = (rows - 1) * cols + random.int(0, cols - 1);
  const maze = generateMaze(random, { rows, cols, start, winding: 1, grain });
  const m = readMaze(maze);
  const all = links(m);
  const ahead = layers(all, start, snips);

  // The way out lies in the top rows, where every snip earns its keep.
  let exit = maze.exit;
  let top = -Infinity;
  for (let i = 0; i < 3 * cols; i++) {
    const par = ahead.best(i);
    let least = Infinity;
    for (let k = 1; k <= snips; k++)
      least = Math.min(least, ahead.best(i, k - 1) - ahead.best(i, k));
    const winds = par - apart(cols, start, i);
    const s =
      Math.min(least, L.saves) * 10 +
      Math.min(Math.max(0, least - L.saves), 2) -
      // A snip that saves a great deal is easy to spot.
      (L.sly ? Math.min(Math.max(0, least - L.saves - 4), 10) * 2 : 0) +
      Math.min(winds, L.winds) * 6 +
      // Easy mazes stay short.
      (L.sly ? Math.min(Math.max(0, winds - L.winds), 4) : -Math.max(0, winds - L.winds - 2) * 10) +
      (L.sly ? Math.min(par, rows + L.winds) * 2 : 0) +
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
  const plain = new Set(ahead.way(exit, 0)!);
  let last = -9;
  let turns = 0;
  let run = 0;
  let longest = 0;
  let sly = 0;
  for (let x = 1; x < way.length; x++) {
    const a = way[x - 1];
    const b = way[x];
    if (x > 1 && b - a !== a - way[x - 2]) {
      turns++;
      run = 1;
    } else run++;
    longest = Math.max(longest, run);
    if (!all.cut[a].includes(b)) continue;
    if (x - last < 4) score -= 16;
    if (x <= 2 || x >= way.length - 2) score -= 14;
    // Snips away from the gate, off the line to it, or off the plain way surprise.
    if (apart(cols, b, exit) > apart(cols, a, exit)) sly += 3;
    else if (b !== a - cols) sly += 2;
    if (apart(cols, start, a) + apart(cols, a, exit) - apart(cols, start, exit) >= 6) sly += 1;
    if (!plain.has(a)) sly += 1;
    last = x;
  }
  score += Math.min(turns, L.turns) * 4 - Math.max(0, longest - 5) * 6;
  score += Math.min(sly, 3 + snips) * 6 * L.sly;
  // A nearly straight way is too plain, however sly its snips.
  score -= Math.max(0, L.winds - 4 - (par - apart(cols, start, exit))) * 15;

  return { hedge: { ...maze, exit, snips, par }, score, all, ahead };
}

/** Looks closer at a promising maze: how hard its snips are to spot. */
function study(t: Try, L: Level): number {
  const { hedge, all, ahead } = t;
  const { cols, start, exit, snips, par } = hedge;
  let score = t.score;
  const firsts: number[] = [];

  // Few hedges should serve as the first snip of a shortest way, while
  // others elsewhere come temptingly close.
  const back = layers(all, exit, snips - 1);
  const solo = ahead.best(exit, 1);
  const near: number[] = [];
  let obvious = false;
  for (let i = 0; i < all.n; i++)
    for (const j of all.cut[i]) {
      const d = ahead.at(i, 0) + 1 + back.best(j);
      if (d === par) {
        firsts.push(i);
        if (ahead.at(i, 0) + 1 + back.best(j, 0) === solo) obvious = true;
      } else if (d <= par + 4) near.push(i);
    }
  score -= Math.max(0, firsts.length - L.choices) * 6;
  if (L.sly) {
    let decoys = 0;
    const taken = firsts.slice();
    for (const i of near) {
      if (decoys >= 4) break;
      if (taken.some((j) => apart(cols, i, j) < 3)) continue;
      taken.push(i);
      decoys++;
    }
    score += decoys * 4 * L.sly;
    if (!obvious) score += 12 * L.sly;
    const lost = greedy(all, start, exit, snips) - par;
    if (lost > 0) score += (30 + Math.min(lost, 6) * 4) * L.sly;
  }
  return score;
}

export function makeHedge(level: Strength, random: Random): Hedge {
  const L = LEVELS[level] ?? LEVELS.medium;
  const seen: Try[] = [];
  for (let k = 0; k < L.tries; k++) seen.push(attempt(random, L));
  seen.sort((a, b) => b.score - a.score);
  return generate<Try>(random, {
    make: (_, k) => seen[k],
    score: (t) => study(t, L),
    tries: L.study,
    fallback: seen[0],
  }).hedge;
}
