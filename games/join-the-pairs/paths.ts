// Rules and solver for Join the Pairs. A board is one character per square,
// row by row: '.' for open ground and a digit from 1 for each end of a pair.
import { type GridShape, grid, type Solutions } from 'zolvery';

export interface Pairs {
  map: string;
}

/** A step draws one pair's whole path, starting on one of its ends. A lone end erases it. */
export type Path = number[];

export interface Drawn extends Pairs {
  steps: Path[];
}

export const MOST_STEPS = 400;

const shapes = new Map<number, { g: GridShape; near: number[][] }>();
function shape(n: number) {
  let s = shapes.get(n);
  if (!s) {
    const g = grid(n);
    s = { g, near: g.cells.map((i) => g.neighbors(i)) };
    shapes.set(n, s);
  }
  return s;
}
const side = (map: string) => Math.round(Math.sqrt(map.length));
export const shapeOf = (map: string) => shape(side(map)).g;

/** The pair whose end is on square `i`, from 1, or 0. */
export function endAt(map: string, i: number): number {
  const c = map.charCodeAt(i) - 48;
  return c > 0 && c < 10 ? c : 0;
}

/** The two ends of each pair, pair 1 first. */
export function endsOf(map: string): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < map.length; i++) {
    const k = endAt(map, i) - 1;
    if (k < 0) continue;
    if (out[k]) out[k][1] = i;
    else out[k] = [i, -1];
  }
  return out;
}

export function read(map: string): Pairs {
  const n = side(map);
  if (n * n !== map.length || n < 4 || n > 8 || !/^[.1-9]+$/.test(map))
    throw new Error('A board is a square of 4 to 8 using . and digits 1 to 9');
  const ends = endsOf(map);
  if (ends.length < 2) throw new Error('A board needs at least two pairs');
  for (let k = 0; k < ends.length; k++) {
    let seen = 0;
    for (let i = 0; i < map.length; i++) if (endAt(map, i) === k + 1) seen++;
    if (seen !== 2) throw new Error(`Number ${k + 1} must appear exactly twice`);
  }
  return { map };
}

export function problem({ map, steps }: Drawn, path: unknown): string {
  if (steps.length >= MOST_STEPS) return 'Too many strokes. Undo a few or clear the board';
  const { g, near } = shape(side(map));
  if (!Array.isArray(path) || !path.length || path.length > map.length)
    return 'Draw a path from a number';
  if (!path.every((i) => g.isCell(i))) return 'There is no such square';
  const k = endAt(map, path[0]);
  if (!k) return 'Start on a number';
  const seen = new Set<number>([path[0]]);
  for (let j = 1; j < path.length; j++) {
    const i = path[j];
    if (!near[path[j - 1]].includes(i)) return 'Paths go up, down, left, or right';
    if (seen.has(i)) return "A path can't cross itself";
    seen.add(i);
    const e = endAt(map, i);
    if (e && e !== k) return "Paths can't cross another number";
    if (e && j < path.length - 1) return 'A path stops at its other end';
  }
  return '';
}

/** Lays `path` over the others, cutting any it crosses. */
export function lay(map: string, paths: Path[], path: Path): Path[] {
  const k = endAt(map, path[0]) - 1;
  const out = paths.slice();
  for (let o = 0; o < out.length; o++) {
    if (o === k || out[o].length < 2) continue;
    const cut = out[o].findIndex((i, j) => j > 0 && !endAt(map, i) && path.includes(i));
    if (cut > 0) out[o] = out[o].slice(0, cut);
  }
  out[k] = path;
  return out;
}

/** Each pair's path as it stands. An empty list means none. */
export function pathsOf({ map, steps }: Drawn): Path[] {
  let out: Path[] = endsOf(map).map(() => []);
  for (const s of steps) out = lay(map, out, s);
  return out;
}

export const isJoined = (map: string, path: Path) =>
  path.length > 1 && endAt(map, path[path.length - 1]) > 0;

export function finished(d: Drawn): boolean {
  let covered = 0;
  for (const p of pathsOf(d)) {
    if (!isJoined(d.map, p)) return false;
    covered += p.length;
  }
  return covered === d.map.length;
}

const same = (a: Path, b: Path) =>
  a.length === b.length &&
  (a.every((v, i) => v === b[i]) || a.every((v, i) => v === b[b.length - 1 - i]));

/** Keeps the right paths and adds the shortest missing one. */
export function help({ map, steps, solution }: Drawn & { solution: Path[] }): Path[] {
  const now = pathsOf({ map, steps });
  const right = solution.filter((p) => same(p, now[endAt(map, p[0]) - 1]));
  const missing = solution.filter((p) => !right.includes(p)).sort((a, b) => a.length - b.length);
  return [...right, missing[0]];
}

/**
 * Looks for ways to join every pair and fill the board, stopping after
 * `limit` ways or `most` tries. Always extends the end with the fewest ways on.
 */
export function search(map: string, limit = 2, most = 5000): Solutions<Path[]> & { tried: number } {
  const { near } = shape(side(map));
  const size = map.length;
  const ends = endsOf(map);
  const owner: number[] = [];
  for (let i = 0; i < size; i++) owner.push(endAt(map, i));
  // Two halves per pair, grown toward each other.
  const halves: Path[] = [];
  for (const [a, b] of ends) halves.push([a], [b]);
  const done = ends.map(() => false);
  let left = size - halves.length;
  const out = { found: 0, list: [] as Path[][], cut: false, tried: 0 };
  const mark = owner.map(() => 0);
  const queue = owner.map(() => 0);
  let stamp = 0;

  const tip = (h: number) => halves[h][halves[h].length - 1];

  /** False when some open square is stranded or a pair is split. */
  const sound = () => {
    const here = ++stamp;
    for (let s = 0; s < size; s++) {
      if (owner[s] || mark[s] === here) continue;
      let n = 0;
      queue[n++] = s;
      mark[s] = here;
      let touch = 0;
      for (let q = 0; q < n; q++) {
        const i = queue[q];
        let ways = 0;
        const around = near[i];
        for (let w = 0; w < around.length; w++) {
          const j = around[w];
          if (!owner[j]) {
            ways++;
            if (mark[j] !== here) {
              mark[j] = here;
              queue[n++] = j;
            }
          } else {
            const k = owner[j] - 1;
            if (done[k]) continue;
            const h = tip(2 * k) === j ? 2 * k : tip(2 * k + 1) === j ? 2 * k + 1 : -1;
            if (h >= 0) {
              ways++;
              touch |= 1 << h;
            }
          }
        }
        if (ways < 2) return false;
      }
      // Some pair must have both halves on this patch.
      if (!(touch & (touch >> 1) & 0x15555)) return false;
    }
    return true;
  };

  const go = () => {
    let pick = -1;
    let best: number[] = [];
    for (let h = 0; h < halves.length; h++) {
      if (done[h >> 1]) continue;
      const other = tip(h ^ 1);
      const ways: number[] = [];
      const around = near[tip(h)];
      for (let w = 0; w < around.length; w++)
        if (!owner[around[w]] || around[w] === other) ways.push(around[w]);
      if (!ways.length) return;
      if (pick < 0 || ways.length < best.length) {
        pick = h;
        best = ways;
        if (ways.length === 1) break;
      }
    }
    if (pick < 0) {
      if (left) return;
      out.found++;
      out.list.push(ends.map((_, k) => halves[2 * k].concat(halves[2 * k + 1].slice().reverse())));
      return;
    }
    const k = pick >> 1;
    for (const j of best) {
      if (out.found >= limit || out.cut) return;
      if (++out.tried > most) {
        out.cut = true;
        return;
      }
      if (owner[j]) {
        done[k] = true;
        if (sound()) go();
        done[k] = false;
      } else {
        owner[j] = k + 1;
        halves[pick].push(j);
        left--;
        if (sound()) go();
        left++;
        halves[pick].pop();
        owner[j] = 0;
      }
    }
  };
  if (sound()) go();
  return out;
}
