// Rules and solver for Tallywalk. The map holds one character per square:
// '.' open ground, '*' a mushroom, '#' a tree, 'S' the start, 'H' home, and
// a digit for the number of mushrooms picked before reaching that square.
import { type GridShape, grid, ORTHO, type Solutions, sharedSteps, solutions } from 'zolvery';

export interface Woods {
  map: string;
}

/** `steps` are the squares walked after the start. */
export interface Walk extends Woods {
  steps: number[];
}

const shapes = new Map<number, GridShape>();
export function shapeOf(map: string): GridShape {
  const n = Math.round(Math.sqrt(map.length));
  let g = shapes.get(n);
  if (!g) {
    g = grid(n);
    shapes.set(n, g);
  }
  return g;
}

/** The number on a square, or -1. */
export function clueAt(map: string, i: number): number {
  const c = map.charCodeAt(i) - 48;
  return c >= 0 && c <= 9 ? c : -1;
}

export function count(map: string, what: string): number {
  let n = 0;
  for (let i = 0; i < map.length; i++) if (map[i] === what) n++;
  return n;
}

export const length = (map: string) => map.length - count(map, '#');

export function picked(map: string, path: readonly number[]): number {
  let n = 0;
  for (const i of path) if (map[i] === '*') n++;
  return n;
}

const near = (g: GridShape, a: number, b: number) =>
  Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b)) === 1;

/** Reads a map written as one character per square. */
export function read(map: string): Woods {
  const n = Math.round(Math.sqrt(map.length));
  if (n * n !== map.length || n < 3 || n > 9 || !/^[.*#SH0-9]+$/.test(map)) {
    throw new Error('A map is a square of 3 to 9 using . * # S H and digits');
  }
  if (count(map, 'S') !== 1 || count(map, 'H') !== 1) {
    throw new Error('A map needs one start (S) and one home (H)');
  }
  return { map };
}

/** Every square walked, starting with the start. */
export const pathOf = ({ map, steps }: Walk) => [map.indexOf('S'), ...steps];

/** Why a step can't be taken, or ''. */
export function problem({ map, steps }: Walk, i: unknown): string {
  const g = shapeOf(map);
  if (!g.isCell(i)) return 'There is no such square';
  if (map[i] === '#') return 'A tree is in the way';
  if (map[i] === 'S' || steps.includes(i)) return 'You have walked there already';
  const head = steps.length ? steps[steps.length - 1] : map.indexOf('S');
  if (!near(g, head, i)) return 'Walk to a square beside the end of your path';
  return '';
}

/** Squares whose number disagrees with the path, or can no longer agree. */
export function broken(w: Walk): number[] {
  const { map } = w;
  const out: number[] = [];
  const seen = new Set<number>();
  let n = 0;
  for (const i of w.steps) {
    seen.add(i);
    if (map[i] === '*') n++;
    const c = clueAt(map, i);
    if (c >= 0 && c !== n) out.push(i);
  }
  for (let i = 0; i < map.length; i++) {
    const c = clueAt(map, i);
    if (c >= 0 && c < n && !seen.has(i)) out.push(i);
  }
  return out;
}

export function finished({ map, steps }: Walk): boolean {
  if (steps.length !== length(map) - 1 || map[steps[steps.length - 1]] !== 'H') return false;
  let n = 0;
  for (const i of steps) {
    if (map[i] === '*') n++;
    const c = clueAt(map, i);
    if (c >= 0 && c !== n) return false;
  }
  return true;
}

/** Keeps the right steps and walks on to the next number or a few squares more. */
export function help({ map, steps, solution }: Walk & { solution: number[] }): number[] {
  const k = sharedSteps(steps, solution);
  let end = k;
  while (end < solution.length) {
    end++;
    if (end - k >= 3 && (clueAt(map, solution[end - 1]) >= 0 || end - k >= 5)) break;
  }
  return solution.slice(0, end);
}

/** Looks for the steps that fit the map, stopping after `limit` ways. */
export function search(
  map: string,
  limit = 2,
  most = 20_000,
): Solutions<number[]> & {
  tried: number;
} {
  const g = shapeOf(map);
  const size = map.length;
  const total = length(map);
  const start = map.indexOf('S');
  const home = map.indexOf('H');
  const near: number[][] = [];
  const seen: number[] = [];
  const clue: number[] = [];
  const food: number[] = [];
  // How many numbers of each value are still ahead.
  const ahead = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < size; i++) {
    near.push(g.neighbors(i, ORTHO).filter((j) => map[j] !== '#'));
    seen.push(map[i] === '#' ? 1 : 0);
    clue.push(clueAt(map, i));
    food.push(map[i] === '*' ? 1 : 0);
    if (clue[i] >= 0) ahead[clue[i]]++;
  }
  const mark: number[] = seen.map(() => 0);
  const queue: number[] = seen.map(() => 0);
  let stamp = 0;
  const path = [start];
  seen[start] = 1;
  let n = 0;
  let tried = 0;

  // Every open square must stay reachable and have a way in and out.
  const open = (h: number) => {
    stamp++;
    let head = 0;
    let tail = 0;
    queue[tail++] = h;
    mark[h] = stamp;
    while (head < tail) {
      const x = queue[head++];
      const list = near[x];
      let ways = 0;
      for (let k = 0; k < list.length; k++) {
        const j = list[k];
        if (seen[j] && j !== h) continue;
        ways++;
        if (mark[j] !== stamp) {
          mark[j] = stamp;
          queue[tail++] = j;
        }
      }
      if (x !== h && ways < (x === home ? 1 : 2)) return false;
    }
    return tail - 1 === total - path.length;
  };

  const found = solutions<number[], number>(
    {
      choices() {
        tried++;
        if (path.length === total) return null;
        const h = path[path.length - 1];
        if (path.length > 1 && !open(h)) return [];
        const out: number[] = [];
        const list = near[h];
        for (let k = 0; k < list.length; k++) {
          const j = list[k];
          if (seen[j]) continue;
          if (j === home && path.length < total - 1) continue;
          if (food[j] && ahead[n] > 0) continue;
          if (clue[j] >= 0 && clue[j] !== n) continue;
          out.push(j);
        }
        return out;
      },
      play(j) {
        seen[j] = 1;
        path.push(j);
        n += food[j];
        if (clue[j] >= 0) ahead[clue[j]]--;
      },
      undo(j) {
        if (clue[j] >= 0) ahead[clue[j]]++;
        n -= food[j];
        path.pop();
        seen[j] = 0;
      },
      answer: () => path.slice(1),
    },
    limit,
    most,
  );
  return { ...found, tried };
}
