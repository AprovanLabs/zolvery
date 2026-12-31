// A course of dots run from the bottom to the top. Each move repeats the
// last one, changed by at most one dot across and one dot along.

export const W = 11;
export const H = 15;
/** The most dots one move covers across or along. */
export const TOP = 4;
/** The most moves a run may take. */
export const LIMIT = 40;

export interface Course {
  /** One character per dot, row by row from the top: `.` road, `#` off the road. */
  map: string;
  start: number;
  /** The fewest moves that finish. */
  par: number;
}

export const rowOf = (i: number) => Math.floor(i / W);
export const colOf = (i: number) => i % W;
export const isFinish = (i: number) => i >= 0 && i < W;
const road = (map: string, r: number, c: number) =>
  r >= 0 && r < H && c >= 0 && c < W && map[r * W + c] === '.';

/**
 * Where a move from `from` by `dr`, `dc` lands, or -1 when it leaves the road.
 * Each dot owns the square around it, and the line must stay on road squares.
 * A move past the top row stops where it crosses that row.
 */
export function land(map: string, from: number, dr: number, dc: number): number {
  if (!dr && !dc) return -1;
  if (Math.abs(dr) > TOP || Math.abs(dc) > TOP) return -1;
  let r = rowOf(from);
  let c = colOf(from);
  const ar = Math.abs(dr);
  const ac = Math.abs(dc);
  const sr = Math.sign(dr);
  const sc = Math.sign(dc);
  let i = 0;
  let j = 0;
  while (i < ar || j < ac) {
    // Compare when the line next crosses a row edge and a column edge.
    const tr = i < ar ? (2 * i + 1) * ac : Number.POSITIVE_INFINITY;
    const tc = j < ac ? (2 * j + 1) * ar : Number.POSITIVE_INFINITY;
    if (ar && ac && tr === tc) {
      // Through a corner: both sides must be road.
      if (!road(map, r + sr, c) || !road(map, r, c + sc)) return -1;
      r += sr;
      c += sc;
      i++;
      j++;
    } else if (!ac || (ar && tr < tc)) {
      r += sr;
      i++;
    } else {
      c += sc;
      j++;
    }
    if (!road(map, r, c)) return -1;
    if (r === 0) {
      // Stop in the column where the line meets the finish row.
      const x = colOf(from) + Math.sign(dc) * Math.round((ac * rowOf(from)) / ar);
      return road(map, 0, x) ? x : c;
    }
  }
  return r * W + c;
}

export interface Spot {
  at: number;
  dr: number;
  dc: number;
}

export function spotAfter(start: number, steps: readonly number[]): Spot {
  const n = steps.length;
  if (!n) return { at: start, dr: 0, dc: 0 };
  const at = steps[n - 1];
  const was = n > 1 ? steps[n - 2] : start;
  return { at, dr: rowOf(at) - rowOf(was), dc: colOf(at) - colOf(was) };
}

export interface Choice {
  /** Change from the last move: -1, 0, or 1. */
  ar: number;
  ac: number;
  /** The dot aimed at, which may lie off the board. */
  r: number;
  c: number;
  /** Where it lands, or -1. */
  to: number;
}

/** The nine choices from a spot, row by row. */
export function choices(map: string, { at, dr, dc }: Spot): Choice[] {
  const out: Choice[] = [];
  for (let ar = -1; ar <= 1; ar++)
    for (let ac = -1; ac <= 1; ac++) {
      const vr = dr + ar;
      const vc = dc + ac;
      out.push({ ar, ac, r: rowOf(at) + vr, c: colOf(at) + vc, to: land(map, at, vr, vc) });
    }
  return out;
}

export const reach = (map: string, s: Spot) =>
  [...new Set(choices(map, s).map((x) => x.to))].filter((i) => i >= 0);

export function problem(c: Pick<Course, 'map' | 'start'>, steps: readonly number[], to: number) {
  const s = spotAfter(c.start, steps);
  if (isFinish(s.at)) return 'You have crossed the finish';
  if (steps.length >= LIMIT) return 'That run is too long. Undo some moves.';
  if (!Number.isInteger(to) || to < 0 || to >= W * H) return 'Choose a dot';
  return reach(c.map, s).includes(to) ? '' : "You can't reach that dot";
}

// Search

const V = TOP * 2 + 1;
const keyOf = (at: number, dr: number, dc: number) => (at * V + dr + TOP) * V + dc + TOP;

export interface Search {
  /** One shortest run, or null. */
  run: number[] | null;
  /** How many shortest runs there are. */
  ways: number;
}

/** Breadth-first search for the shortest runs from a spot. Gives up past `budget` spots. */
export function search(map: string, from: Spot, most = LIMIT, budget = 1e9): Search {
  const size = W * H * V * V;
  const prev = new Int32Array(size).fill(-2);
  const ways = new Float64Array(size);
  const dist = new Uint8Array(size);
  const first = keyOf(from.at, from.dr, from.dc);
  prev[first] = -1;
  ways[first] = 1;
  // Landing spots repeat across speeds, so remember them.
  const memo = new Int16Array(size).fill(-2);
  let layer = [first];
  let spent = 0;
  for (let depth = 0; depth < most && layer.length; depth++) {
    const next: number[] = [];
    let won = -1;
    let count = 0;
    spent += layer.length;
    if (spent > budget) break;
    for (const k of layer) {
      const dc = (k % V) - TOP;
      const dr = (Math.floor(k / V) % V) - TOP;
      const at = Math.floor(k / (V * V));
      for (let vr = Math.max(-TOP, dr - 1); vr <= Math.min(TOP, dr + 1); vr++)
        for (let vc = Math.max(-TOP, dc - 1); vc <= Math.min(TOP, dc + 1); vc++) {
          const m = keyOf(at, vr, vc);
          let to = memo[m];
          if (to === -2) {
            to = land(map, at, vr, vc);
            memo[m] = to;
          }
          if (to < 0) continue;
          const n = keyOf(to, vr, vc);
          if (isFinish(to)) {
            count += ways[k];
            if (won < 0) {
              won = n;
              prev[n] = k;
            }
            continue;
          }
          if (prev[n] === -2) {
            prev[n] = k;
            dist[n] = depth + 1;
            ways[n] = ways[k];
            next.push(n);
          } else if (dist[n] === depth + 1) ways[n] += ways[k];
        }
    }
    if (won >= 0) {
      const run: number[] = [];
      for (let k = won; prev[k] >= 0; k = prev[k]) run.push(Math.floor(k / (V * V)));
      return { run: run.reverse(), ways: count };
    }
    layer = next;
  }
  return { run: null, ways: 0 };
}

// Stored courses: the map in runs such as `3#5.`, the start, and a shortest run.

export function writeCourse(map: string, start: number, run: readonly number[]): string {
  const packed = map.replace(/([.#])\1*/g, (m, ch) => `${m.length}${ch}`);
  return `${packed} ${start} ${run.join(',')}`;
}

export function readCourse(text: string): Course & { run: number[] } {
  const m = /^((?:\d{1,3}[.#])+) (\d{1,3}) (\d{1,3}(?:,\d{1,3})*)$/.exec(text);
  if (!m) throw new Error('A course is a map such as 3#8., a start, and a run of dots');
  let map = '';
  for (const [, n, ch] of m[1].matchAll(/(\d+)([.#])/g)) {
    map += ch.repeat(Number(n));
    if (map.length > W * H) break;
  }
  if (map.length !== W * H) throw new Error(`A course has ${W} by ${H} dots`);
  const start = Number(m[2]);
  const run = m[3].split(',').map(Number);
  if (map[start] !== '.' || isFinish(start)) throw new Error('The start must be on the road');
  const c = { map, start, par: run.length };
  run.forEach((to, k) => {
    const why = problem(c, run.slice(0, k), to);
    if (why) throw new Error(`Move ${k + 1} of the run: ${why}`);
  });
  if (!isFinish(run[run.length - 1])) throw new Error('The run must reach the top row');
  return { ...c, run };
}

function flipText(map: string, start: number, run: readonly number[]): string {
  const flip = (i: number) => rowOf(i) * W + (W - 1 - colOf(i));
  let out = '';
  for (let r = 0; r < H; r++) out += [...map.slice(r * W, r * W + W)].reverse().join('');
  return writeCourse(out, flip(start), run.map(flip));
}

/** The same course flipped left to right. */
export function mirror(text: string): string {
  const { map, start, run } = readCourse(text);
  return flipText(map, start, run);
}

// The run read with a course, kept beside it so the view never shows it.
const known = new WeakMap<Course, number[]>();

/** Reads courses and finds their runs in a bank of solved ones. */
export function solver(bank: string) {
  const read = (text: string): Course => {
    const { run, ...c } = readCourse(text);
    known.set(c, run);
    return c;
  };
  const find = (key: string) => {
    const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
    if (!at && !bank.startsWith(key)) return null;
    const end = bank.indexOf('\n', at);
    return bank.slice(at, end < 0 ? undefined : end);
  };
  const solve = (c: Course): number[] | null => {
    const run = known.get(c);
    if (run) return run;
    const head = (t: string) => `${t.split(' ').slice(0, 2).join(' ')} `;
    const plain = writeCourse(c.map, c.start, []);
    const hit = find(head(plain));
    if (hit) return readCourse(hit).run;
    const flipped = find(head(flipText(c.map, c.start, [])));
    if (flipped) return readCourse(mirror(flipped)).run;
    return search(c.map, spotAfter(c.start, [])).run;
  };
  return { read, solve };
}
