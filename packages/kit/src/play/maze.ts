// Seeded mazes on an `edgeGrid`: walls between cells, a start, and an exit.
import type { Random } from '../api';
import { type EdgeGrid, edgeGrid } from './edges';
import { type FloodBoard, type Routes, routes } from './flood';
import { type GenerateOptions, generate, type ScatterOptions, scatter } from './generate';
import type { Dir } from './grid';

/** The walls of a board of cells. `Grid` draws them with its `walls` prop. */
export interface MazeWalls {
  rows: number;
  cols: number;
  /**
   * One value per edge of `edgeGrid(rows, cols)`: 1 for a wall and 0 for an
   * opening. `g.between(a, b)` finds the edge between two cells.
   */
  walls: number[];
}

/** A generated maze as plain data, ready to keep in state. `readMaze` reads it. */
export interface Maze extends MazeWalls {
  start: number;
  exit: number;
}

/** A maze with helpers for moving through it. Works with `flood` and `routes`. */
export interface MazeBoard extends FloodBoard {
  /** The geometry of its cells and edges. */
  readonly grid: EdgeGrid;
  readonly walls: readonly number[];
  /** Neighbors one step away through an opening. */
  neighbors(cell: number): number[];
  /** The neighbor in direction `dir`, or -1 when a wall or the rim is in the way. */
  step(cell: number, dir: Dir): number;
  /** Whether `b` is one step from `a` through an opening. */
  canStep(a: number, b: number): boolean;
  /** Whether a wall stands between the neighboring cells `a` and `b`. */
  walled(a: number, b: number): boolean;
  /** Shortest routes from one cell or several, as `routes` gives them. */
  routes(
    from: number | readonly number[],
    o?: { open?(cell: number): boolean; most?: number },
  ): Routes;
  /** The shortest way from `a` to `b`, both included, or null. */
  path(a: number, b: number): number[] | null;
  /** The cell farthest from `from` on foot. */
  farthest(from: number): number;
  /** Cells with one way out. */
  deadEnds(): number[];
  /** Cells where three or more ways meet. */
  junctions(): number[];
  /** Cells straight ahead in direction `dir` until a wall, `from` left out. */
  ahead(from: number, dir: Dir): number[];
  /**
   * Cells walked by setting off from `from` in direction `dir` and following
   * the passage around bends to the next junction, dead end, or cell that
   * `stop` accepts. `from` is left out.
   */
  follow(from: number, dir: Dir, stop?: (cell: number) => boolean): number[];
  /**
   * Up to `count` cells at least `gap` steps apart on foot, for treasure or
   * enemies. Chooses among every cell unless `from` lists some.
   */
  scatter(
    random: Random,
    count: number,
    o: Omit<ScatterOptions<number>, 'from' | 'apart'> & { from?: readonly number[] },
  ): number[];
}

const mazeGrids = new Map<string, EdgeGrid>();
/** One shared `edgeGrid` per size, so reading a maze stays cheap. */
export function mazeGrid(rows: number, cols: number): EdgeGrid {
  const key = `${rows}x${cols}`;
  let g = mazeGrids.get(key);
  if (!g) {
    g = edgeGrid(rows, cols);
    if (mazeGrids.size >= 16) mazeGrids.clear();
    mazeGrids.set(key, g);
  }
  return g;
}

const mazeWay = (d: Dir) => (d[0] < 0 ? 0 : d[1] > 0 ? 1 : d[0] > 0 ? 2 : d[1] < 0 ? 3 : -1);

/**
 * Reads a maze's walls into helpers for moving through it. Read it again
 * after changing `walls`.
 */
export function readMaze({ rows, cols, walls }: MazeWalls): MazeBoard {
  const g = mazeGrid(rows, cols);
  const size = g.size;
  // Four neighbors per cell in the order of `ORTHO`, -1 where shut.
  const next = new Int32Array(size * 4).fill(-1);
  const open: number[][] = [];
  for (let i = 0; i < size; i++) {
    const s = g.sides(i);
    const list: number[] = [];
    for (let d = 0; d < 4; d++) {
      if (walls[s[d]]) continue;
      const j = g.across(s[d], i);
      if (j < 0) continue;
      next[i * 4 + d] = j;
      list.push(j);
    }
    open.push(list);
  }
  const board: FloodBoard = { size, neighbors: (i) => open[i] ?? [] };
  const step = (i: number, dir: Dir) => {
    const d = mazeWay(dir);
    return d < 0 || !g.isCell(i) ? -1 : next[i * 4 + d];
  };
  return {
    size,
    grid: g,
    walls,
    neighbors: (i) => (open[i] ?? []).slice(),
    step,
    canStep: (a, b) => !!open[a]?.includes(b),
    walled(a, b) {
      if (!g.isCell(a)) return false;
      const e = g.between(a, b);
      return e >= 0 && !!walls[e];
    },
    routes: (from, o) => routes(board, from, o),
    path(a, b) {
      if (!g.isCell(a) || !g.isCell(b)) return null;
      const r = routes(board, a);
      return r.steps[b] < 0 ? null : r.path(b)!.reverse();
    },
    farthest(from) {
      const r = routes(board, from).reached;
      return r.length ? r[r.length - 1] : from;
    },
    deadEnds: () => g.cells.filter((i) => open[i].length === 1),
    junctions: () => g.cells.filter((i) => open[i].length > 2),
    ahead(from, dir) {
      const out: number[] = [];
      for (let j = step(from, dir); j >= 0; j = step(j, dir)) out.push(j);
      return out;
    },
    follow(from, dir, stop) {
      const out: number[] = [];
      let prev = from;
      let i = step(from, dir);
      while (i >= 0 && i !== from) {
        out.push(i);
        if (open[i].length !== 2 || stop?.(i)) break;
        const j = open[i][0] === prev ? open[i][1] : open[i][0];
        prev = i;
        i = j;
      }
      return out;
    },
    scatter(random, count, o) {
      const seen = new Map<number, readonly number[]>();
      const steps = (a: number) => {
        let s = seen.get(a);
        if (!s) {
          s = routes(board, a).steps;
          seen.set(a, s);
        }
        return s;
      };
      return scatter(random, count, {
        ...o,
        from: o.from ?? g.cells,
        apart(a, b) {
          const d = steps(a)[b];
          return d < 0 ? Infinity : d;
        },
      });
    },
  };
}

export interface MazeOptions extends Pick<GenerateOptions<Maze>, 'playable' | 'score' | 'enough'> {
  rows: number;
  /** Defaults to `rows`. */
  cols?: number;
  /** Where the way in is. Defaults to the bottom left corner. */
  start?: number;
  /** Where the way out is. Defaults to the cell farthest from `start`. */
  exit?: number;
  /** From 0 for many short branches to 1 for long winding passages. Defaults to 0.8. */
  winding?: number;
  /**
   * From -1 for passages that mostly run up and down to 1 for passages that
   * mostly run across. Defaults to 0, with no leaning.
   */
  grain?: number;
  /**
   * The share of dead ends, from 0 to 1, opened into loops so there is more
   * than one way through. Defaults to 0, which leaves exactly one way.
   */
  loops?: number;
  /** How many open rooms to clear among the passages. Defaults to 0. */
  rooms?: number;
  /** The side of each square room in cells. Defaults to 2. */
  roomSize?: number;
  /**
   * Which cells belong to the maze, for one that isn't a rectangle. Cells cut
   * off from `start` are left out too. Hide left-out cells on `Grid`.
   */
  keep?(cell: number): boolean;
  /** Fewest steps from `start` to `exit`. */
  least?: number;
  /** Most mazes to try when `least`, `playable`, or `score` is given. Defaults to 8. */
  tries?: number;
}

function carveMaze(random: Random, g: EdgeGrid, o: MazeOptions, start: number, inside: boolean[]) {
  const walls = g.fillEdges(() => 1);
  const winding = o.winding ?? 0.8;
  const grain = o.grain ?? 0;
  const seen = new Uint8Array(g.size);
  const active = [start];
  seen[start] = 1;
  const fresh: number[] = [];
  while (active.length) {
    const k = random.next() < winding ? active.length - 1 : random.int(0, active.length - 1);
    const i = active[k];
    const s = g.sides(i);
    fresh.length = 0;
    for (let d = 0; d < 4; d++) {
      const j = g.across(s[d], i);
      if (j >= 0 && inside[j] && !seen[j]) fresh.push(s[d]);
    }
    if (!fresh.length) {
      active.splice(k, 1);
      continue;
    }
    if (grain && fresh.length > 1 && random.next() < Math.abs(grain)) {
      // Crossing a wall that runs down goes across.
      let n = 0;
      for (let d = 0; d < fresh.length; d++) if (g.flat(fresh[d]) === grain < 0) n++;
      if (n && n < fresh.length) {
        n = 0;
        for (let d = 0; d < fresh.length; d++)
          if (g.flat(fresh[d]) === grain < 0) fresh[n++] = fresh[d];
        fresh.length = n;
      }
    }
    const e = fresh[random.int(0, fresh.length - 1)];
    const j = g.across(e, i);
    walls[e] = 0;
    seen[j] = 1;
    active.push(j);
  }

  const loops = o.loops ?? 0;
  if (loops > 0)
    for (const i of g.cells) {
      if (!inside[i] || g.drawn(walls, i) !== 3 || random.next() >= loops) continue;
      const shut = g.sides(i).filter((e) => walls[e] && inside[g.across(e, i)]);
      if (!shut.length) continue;
      // Opening into another dead end clears two at once.
      const ends = shut.filter((e) => g.drawn(walls, g.across(e, i)) === 3);
      walls[random.pick(ends.length ? ends : shut)] = 0;
    }

  const side = Math.max(2, Math.floor(o.roomSize ?? 2));
  if (o.rooms && side <= g.rows && side <= g.cols) {
    const corners = g.cells.filter((i) => {
      const r = g.row(i);
      const c = g.col(i);
      if (r + side > g.rows || c + side > g.cols) return false;
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) if (!inside[g.at(r + y, c + x)]) return false;
      return true;
    });
    for (const i of scatter(random, o.rooms, { from: corners, gap: side + 1, apart: g.distance }))
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          const s = g.sides(i + y * g.cols + x);
          if (x < side - 1) walls[s[1]] = 0;
          if (y < side - 1) walls[s[2]] = 0;
        }
  }
  return walls;
}

/**
 * Makes a maze in which every cell can be reached from `start`. Call it in
 * `setup` and keep the result in state. With `least`, `playable`, or `score`
 * it tries several, as `generate` does, and settles for the one with the
 * longest way when none will do.
 */
export function generateMaze(random: Random, o: MazeOptions): Maze {
  const rows = Math.max(1, Math.floor(o.rows));
  const cols = Math.max(1, Math.floor(o.cols ?? rows));
  const g = mazeGrid(rows, cols);
  const keep = o.keep ?? (() => true);
  let start = g.isCell(o.start) && keep(o.start) ? o.start : g.at(rows - 1, 0);
  if (!keep(start)) start = g.cells.find(keep) ?? start;
  const inside = g.fill(() => false);
  const group = [start];
  inside[start] = true;
  for (let k = 0; k < group.length; k++)
    for (const j of g.neighbors(group[k]))
      if (!inside[j] && keep(j)) {
        inside[j] = true;
        group.push(j);
      }

  const length = new Map<Maze, number>();
  let longest: Maze | null = null;
  const make = (r: Random): Maze => {
    const walls = carveMaze(r, g, o, start, inside);
    const way = routes({ size: g.size, neighbors: (i) => g.open(walls, i) }, start);
    const far = way.reached.length ? way.reached[way.reached.length - 1] : start;
    const exit = g.isCell(o.exit) && inside[o.exit] ? o.exit : far;
    const m: Maze = { rows, cols, walls, start, exit };
    length.set(m, way.steps[exit]);
    if (!longest || way.steps[exit] > length.get(longest)!) longest = m;
    return m;
  };
  if (!o.least && !o.playable && !o.score) return make(random);
  return generate(random, {
    make,
    playable: (m) => length.get(m)! >= (o.least ?? 0) && (!o.playable || o.playable(m)),
    score: o.score,
    enough: o.enough,
    tries: o.tries ?? 8,
    fallback: () => longest ?? make(random),
  });
}
