// A generated course of forks: a chain of junctions, each joined to the next
// by a long way and a short way, with a few marked stops on each.
import {
  alongPath,
  generate,
  type Point,
  pathLength,
  type Random,
  roundCorners,
  scatter,
} from 'zolvery';

/** One way between two junctions. `marks` are indexes of its marked stops, lowest first. */
export interface Way {
  length: number;
  marks: number[];
}

export interface Fork {
  long: Way;
  short: Way;
  /** Whole numbers from 0 to 99 that shape how the fork is drawn. */
  shape: number[];
}

export interface ForkOptions {
  /** How many forks the course has. */
  count: number;
  /** Pairs of [long length, short length] to choose from. */
  lengths: readonly (readonly [long: number, short: number])[];
  /** Marked stops on each long and each short way. */
  marks: readonly [long: number, short: number];
  /** Least distance in stops between two marks on one way. Defaults to 2. */
  gap?: number;
  /** How good a fork is, given the forks after it. The best of `tries` is kept. */
  score?(fork: Fork, after: readonly Fork[]): number;
  tries?: number;
  /** Most stops on all long ways together, so the course keeps its size. */
  most?: number;
  fallback: Fork;
}

function way(random: Random, length: number, marks: number, gap: number): Way | null {
  const from = Array.from({ length }, (_, i) => i);
  const chosen = scatter(random, marks, { from, gap, apart: (a, b) => Math.abs(a - b) });
  return chosen.length < marks ? null : { length, marks: chosen.sort((a, b) => a - b) };
}

/** Makes a course of forks, listed from the start. Call it in `setup` and keep it in state. */
export function forkCourse(random: Random, o: ForkOptions): Fork[] {
  const after: Fork[] = [];
  const least = Math.min(...o.lengths.map(([l]) => l));
  let used = 0;
  // From the end backward, since what a fork is worth depends on what follows.
  for (let i = 0; i < o.count; i++) {
    const room = (o.most ?? Infinity) - used - least * (o.count - 1 - i);
    const fits = o.lengths.filter(([l]) => l <= room);
    // Lengths are settled first, so scoring doesn't crowd any of them out.
    const [a, b] = random.pick(fits.length ? fits : o.lengths);
    const fork = generate<Fork>(random, {
      make: (r) => {
        const long = way(r, a, o.marks[0], o.gap ?? 2);
        const short = way(r, b, o.marks[1], o.gap ?? 2);
        return long && short && { long, short, shape: [0, 1, 2, 3].map(() => r.int(0, 99)) };
      },
      score: o.score && ((f) => o.score!(f, after)),
      tries: o.tries ?? 8,
      fallback: o.fallback,
    });
    used += fork.long.length;
    after.unshift(fork);
  }
  return after;
}

/** A course as numbered stops. Stop 0 is the start, the last is the end, and every step goes to a higher number. */
export interface Course {
  /** The stops one step on from each. */
  next: number[][];
  /** The way each stop lies on: 0 for a junction, 1 long, 2 short. */
  way: number[];
  marked: boolean[];
  /** The fork each stop belongs to. A junction belongs to the fork it opens. */
  fork: number[];
  /** The place of each stop along its way, from 0. */
  index: number[];
  /** The junction that opens each fork, then the end. */
  junctions: number[];
  end: number;
}

export function courseOf(forks: readonly Fork[]): Course {
  const c: Course = { next: [], way: [], marked: [], fork: [], index: [], junctions: [], end: 0 };
  const add = (w: number, f: number, i: number, marked = false) => {
    c.next.push([]);
    c.way.push(w);
    c.marked.push(marked);
    c.fork.push(f);
    c.index.push(i);
    return c.next.length - 1;
  };
  let at = add(0, 0, 0);
  c.junctions.push(at);
  forks.forEach((f, k) => {
    const ends = [f.long, f.short].map((w, n) => {
      let p = at;
      for (let i = 0; i < w.length; i++) {
        const q = add(n + 1, k, i, w.marks.includes(i));
        c.next[p].push(q);
        p = q;
      }
      return p;
    });
    at = add(0, k + 1, 0);
    for (const p of ends) c.next[p].push(at);
    c.junctions.push(at);
  });
  c.end = at;
  return c;
}

/** The stops of one way of fork `k`, from junction to junction. */
export function stopsOf(c: Course, forks: readonly Fork[], k: number, short: boolean): number[] {
  const from = c.junctions[k];
  const first = from + 1 + (short ? forks[k].long.length : 0);
  const n = (short ? forks[k].short : forks[k].long).length;
  return [from, ...Array.from({ length: n }, (_, i) => first + i), c.junctions[k + 1]];
}

/**
 * Every way to walk `steps` from `from`, as the stops passed and reached.
 * Walking stops at the end. Where two ways meet again only the shorter is kept.
 */
export function walks(c: Course, from: number, steps: number): number[][] {
  const found: number[][] = [];
  const path: number[] = [];
  const walk = (at: number, left: number) => {
    if (!left || at === c.end) {
      if (!path.length) return;
      const twin = found.findIndex((p) => p[p.length - 1] === at);
      if (twin < 0) found.push(path.slice());
      else if (path.length <= found[twin].length) found[twin] = path.slice();
      return;
    }
    for (const n of c.next[at]) {
      path.push(n);
      walk(n, left - 1);
      path.pop();
    }
  };
  walk(from, steps);
  return found;
}

// Drawing

export interface DrawnWay {
  /** Its stops from junction to junction. */
  stops: number[];
  /** The points of the line between each stop and the next. */
  legs: Point[][];
  short: boolean;
}

export interface CourseMap {
  width: number;
  height: number;
  /** Where each stop lies. Stops are about one unit apart. */
  at: Point[];
  ways: DrawnWay[];
  /** Whether the start lies on the left. */
  startsLeft: boolean;
}

const SPAN = 6.8;
const EDGE = 0.6;
/** How far a way keeps from the line between two forks. */
const KEEP = 0.55;
const CLOSE = 0.86;

const share = (f: Fork, i: number) => (f.shape[i] ?? 50) / 99;
const apart = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);
const tidy = ([x, y]: Point): Point => [Math.round(x * 100) / 100, Math.round(y * 100) / 100];

/** Corners of both ways of a fork that climbs `rise` from (0, 0) to (SPAN, rise). */
function corners(f: Fork, rise: number, first: boolean): [long: Point[], short: Point[]] {
  const floor = first ? 0.05 : KEEP;
  const roof = rise - KEEP;
  // Shorter long ways cut the far corner.
  const slack = Math.max(0, Math.min(2, 9 - f.long.length));
  const sway = share(f, 0);
  const bend = share(f, 1);
  const long: Point[] = [
    [0, 0],
    [1.1, floor],
    [SPAN * (0.4 + sway * 0.2), floor + sway * 0.3 + slack * 0.08],
    [SPAN - 0.1 - slack * 0.55, floor + 0.05 + slack * 0.12],
    [SPAN, floor + 1.15 + slack * 0.3],
    [SPAN, rise],
  ];
  const lift = Math.max(0, Math.min(1.6, (f.short.length - 4) * 0.8));
  const short: Point[] = [
    [0, 0],
    [0.62 - lift * 0.12, 1.3 + lift * 0.15],
    [2.5 - lift * 0.8 + bend * 0.8, roof - 0.4 + lift * 0.35],
    [SPAN - 1.1, rise - 0.5],
    [SPAN, rise],
  ];
  return [long, short];
}

/** Cuts a line at the given shares of its length. */
function cut(line: Point[], shares: number[]): Point[][] {
  const total = pathLength(line);
  const legs: Point[][] = [];
  let i = 1;
  let gone = 0;
  for (let k = 1; k < shares.length; k++) {
    const stop = shares[k] * total;
    const leg: Point[] = [];
    while (i < line.length - 1) {
      const l = apart(line[i - 1], line[i]);
      if (gone + l >= stop - 0.04) break;
      gone += l;
      if (gone > shares[k - 1] * total + 0.04) leg.push(line[i]);
      i++;
    }
    legs.push(leg);
  }
  return legs;
}

/**
 * Lays a course out as switchbacks climbing a board. Each fork crosses it,
 * the long way around the outside and the short way above. `below` leaves
 * room under the start.
 */
export function courseMap(forks: readonly Fork[], below = 0): CourseMap {
  const c = courseOf(forks);
  const startsLeft = share(forks[0], 3) >= 0.5;
  const at: Point[] = [];
  const drawn: { stops: number[]; line: Point[]; shares: number[]; short: boolean }[] = [];
  let base = 0;
  forks.forEach((f, k) => {
    const rise = 2.5 + Math.max(0, Math.min(2, f.long.length - 7)) * 0.25 + share(f, 2) * 0.15;
    const right = (k % 2 === 0) === startsLeft;
    const [long, short] = corners(f, rise, k === 0);
    for (const [pts, isShort] of [
      [long, false],
      [short, true],
    ] as const) {
      const line = roundCorners(pts, 0.9, { closed: false, steps: 5 }).map(
        ([u, v]): Point => [right ? u : SPAN - u, base + v],
      );
      const stops = stopsOf(c, forks, k, isShort);
      const shares = stops.map((_, i) => i / (stops.length - 1));
      stops.forEach((s, i) => {
        at[s] = alongPath(line, shares[i]);
      });
      drawn.push({ stops, line, shares, short: isShort });
    }
    base += rise;
  });

  // Slide stops along their way until none crowds another.
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (const w of drawn) {
      const n = w.stops.length - 1;
      for (let i = 1; i < n; i++) {
        const s = w.stops[i];
        const room = (p: Point) => {
          let least = 9;
          for (let o = 0; o < at.length; o++) if (o !== s) least = Math.min(least, apart(p, at[o]));
          return least;
        };
        let best = room(at[s]);
        if (best >= CLOSE) continue;
        const step = 0.06 / n;
        for (const by of [step, -step, 2 * step, -2 * step]) {
          const t = w.shares[i] + by;
          if (Math.abs(t - i / n) > 0.3 / n) continue;
          const p = alongPath(w.line, t);
          const r = room(p);
          if (r > best + 0.005) {
            best = r;
            w.shares[i] = t;
            at[s] = p;
            moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }

  const height = base + EDGE * 2 + below;
  const turn = ([x, y]: Point) => tidy([x + EDGE, base - y + EDGE]);
  return {
    width: SPAN + EDGE * 2,
    height: tidy([0, height])[1],
    at: at.map(turn),
    ways: drawn.map((w) => ({
      stops: w.stops,
      short: w.short,
      legs: cut(w.line, w.shares).map((leg) => leg.map(turn)),
    })),
    startsLeft,
  };
}
