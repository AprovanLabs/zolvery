// Seeded rivers: networks of channels that fork and rejoin on their way down
// a valley, and single streams that wind downhill across a grid.
import type { Random } from '../api';
import { type EdgeCost, type EdgeNet, edgeNet, type NetPath } from './edges';
import { flood, routes } from './flood';
import { alongPath, type Bounds, distanceToPath } from './generate';
import { type Dir, type GridShape, ORTHO } from './grid';
import { buildJourney, type Journey, plainJourney } from './journey';
import type { Point } from './physics';
import { budget } from './search';
import { type Solutions, solutions } from './sheet';

/**
 * A river as plain data to keep in state. Points are numbered downstream, so
 * every channel runs from a lower number to a higher one.
 */
export interface River {
  /** Where each point sits. */
  at: [x: number, y: number][];
  /** Each channel as [upstream point, downstream point]. */
  channels: [from: number, to: number][];
  /** Bends along each channel between its ends, where a `journey` river has them. */
  bends?: [x: number, y: number][][];
}

/** Which way water leaves a fork: an index into `below(point)` for each point, or a function that returns one of those channels. */
export type RiverChoice = ArrayLike<number> | ((point: number, below: readonly number[]) => number);

/** How much of the water reaches each point and channel, from 0 to 1. */
export interface RiverOdds {
  points: number[];
  channels: number[];
}

/** A spot on land beside a channel. */
export interface RiverSpot {
  channel: number;
  at: Point;
  /** -1 on the left bank and 1 on the right, facing downstream. */
  side: -1 | 1;
}

export interface RiverSpotOptions {
  /** Distance from the channel. Defaults to 0.4. */
  aside?: number;
  /** Least distance between two spots, and from each spot to `taken`. Defaults to `aside` times 2. */
  gap?: number;
  /** Least distance from any other channel. Defaults to `aside`. */
  clear?: number;
  /** Channels to place spots beside. Defaults to all. */
  channels?: readonly number[];
  /** Most spots beside one channel. Defaults to 1. */
  each?: number;
  /** Keeps every spot inside this area. */
  bounds?: Bounds;
  /** Places to keep `gap` away from, such as the forks. */
  taken?: readonly (readonly [number, number])[];
}

/**
 * An `edgeNet` whose edges are channels with a direction. `path` and
 * `distances` travel downstream only. `<EdgeBoard grid={net}>` draws it.
 */
export interface RiverNet extends EdgeNet {
  /** Points where water starts. */
  readonly springs: readonly number[];
  /** Points where water ends. */
  readonly mouths: readonly number[];
  /** Points where several channels leave. */
  readonly forks: readonly number[];
  /** Points where several channels meet. */
  readonly joins: readonly number[];
  /** The channels leaving a point, from the left bank to the right facing downstream. */
  below(point: number): readonly number[];
  /** The channels arriving at a point. */
  above(point: number): readonly number[];
  /** The channels water follows from `from`, by default the first spring, down to a mouth. */
  flow(choice?: RiverChoice, from?: number): number[];
  /**
   * A value for every point, worked back up from the mouths. `mouth` values
   * each mouth and `join` combines the values at the far ends of the channels
   * below a point, in the order of `below(point)`, which it also receives.
   */
  reckon<T>(
    mouth: (point: number) => T,
    join: (below: T[], point: number, channels: readonly number[]) => T,
  ): T[];
  /** Every point downstream of `point`, nearest first. */
  downstream(point: number): number[];
  /** Every point upstream of `point`, nearest first. */
  upstream(point: number): number[];
  /**
   * The share of water from `from` that reaches each point and channel when
   * it divides evenly at every fork, or by `weight`. Defaults to the first spring.
   */
  odds(from?: number, weight?: (channel: number) => number): RiverOdds;
  /** Up to `limit` different ways downstream from `from` to `to`, or to any mouth. Each is a list of channels. */
  courses(from?: number, to?: number, limit?: number): number[][];
  /** Clear spots beside channels, for fields, mills, or towns. */
  spots(o?: RiverSpotOptions): RiverSpot[];
}

const riverRound = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Reads a river made by `makeRiver` or drawn by hand. Number its points
 * downstream, so that each channel runs to a higher number.
 */
export function riverNet(river: River): RiverNet {
  const { at, channels, bends } = river;
  const net = edgeNet(at, channels);
  const below: number[][] = net.cells.map(() => []);
  const above: number[][] = net.cells.map(() => []);
  channels.forEach(([a, b], e) => {
    if (!(a < b)) throw new Error('Each channel of a river runs to a higher numbered point');
    below[a].push(e);
    above[b].push(e);
  });
  // Orders the ways out of a fork from left to right, facing the way they lead.
  const ahead = (e: number) => bends?.[e]?.[0] ?? at[channels[e][1]];
  for (const i of net.cells) {
    const out = below[i];
    if (out.length < 2) continue;
    const [x, y] = at[i];
    let dx = 0;
    let dy = 0;
    for (const e of out) {
      dx += ahead(e)[0] - x;
      dy += ahead(e)[1] - y;
    }
    const turn = (e: number) => {
      const p = ahead(e);
      return dx * (p[1] - y) - dy * (p[0] - x);
    };
    out.sort((e, f) => turn(e) - turn(f) || e - f);
  }
  const springs = net.cells.filter((i) => !above[i].length);
  const mouths = net.cells.filter((i) => !below[i].length);
  const start = springs[0] ?? 0;
  const down = { size: net.size, neighbors: (i: number) => below[i].map((e) => channels[e][1]) };
  const up = { size: net.size, neighbors: (i: number) => above[i].map((e) => channels[e][0]) };
  const always = () => true;

  const spread = (from: number, cost: EdgeCost | undefined, via: Int32Array | null) => {
    const d: number[] = new Array(net.size).fill(Infinity);
    d[from] = 0;
    for (let i = from; i < net.size; i++) {
      if (d[i] === Infinity) continue;
      for (const e of below[i]) {
        const j = channels[e][1];
        const c = d[i] + (cost === undefined ? 1 : typeof cost === 'function' ? cost(e) : cost[e]);
        if (c < d[j]) {
          d[j] = c;
          if (via) via[j] = e;
        }
      }
    }
    return d;
  };

  return {
    ...net,
    springs,
    mouths,
    forks: net.cells.filter((i) => below[i].length > 1),
    joins: net.cells.filter((i) => above[i].length > 1),
    below: (i) => below[i],
    above: (i) => above[i],
    distances: (from, cost) => spread(from, cost, null),
    path(from, to, cost): NetPath | null {
      const via = new Int32Array(net.size);
      const d = spread(from, cost, via);
      if (d[to] === Infinity) return null;
      const way: number[] = [];
      for (let i = to; i !== from; i = channels[via[i]][0]) way.push(via[i]);
      return { cost: d[to], edges: way.reverse() };
    },
    flow(choice, from = start) {
      const way: number[] = [];
      for (let i = from; below[i]?.length; ) {
        const out = below[i];
        let e = out[0];
        if (out.length > 1 && choice) {
          if (typeof choice === 'function') {
            const c = choice(i, out);
            if (out.includes(c)) e = c;
          } else e = out[choice[i]] ?? out[0];
        }
        way.push(e);
        i = channels[e][1];
      }
      return way;
    },
    reckon<T>(
      mouth: (point: number) => T,
      join: (below: T[], point: number, channels: readonly number[]) => T,
    ) {
      const out: T[] = new Array(net.size);
      for (let i = net.size - 1; i >= 0; i--)
        out[i] = below[i].length
          ? join(
              below[i].map((e) => out[channels[e][1]]),
              i,
              below[i],
            )
          : mouth(i);
      return out;
    },
    downstream: (i) => flood(down, i, always),
    upstream: (i) => flood(up, i, always),
    odds(from = start, weight) {
      const points: number[] = new Array(net.size).fill(0);
      const share: number[] = new Array(channels.length).fill(0);
      points[from] = 1;
      for (let i = from; i < net.size; i++) {
        if (!points[i] || !below[i].length) continue;
        let total = 0;
        for (const e of below[i]) total += weight ? Math.max(0, weight(e)) : 1;
        for (const e of below[i]) {
          share[e] = total
            ? (points[i] * (weight ? Math.max(0, weight(e)) : 1)) / total
            : points[i] / below[i].length;
          points[channels[e][1]] += share[e];
        }
      }
      return { points, channels: share };
    },
    courses(from = start, to, limit = 100) {
      const leads = new Uint8Array(net.size);
      if (to === undefined) leads.fill(1);
      else {
        leads[to] = 1;
        for (const i of flood(up, to, always)) leads[i] = 1;
      }
      if (!leads[from]) return [];
      const way: number[] = [];
      return solutions<number[], number>(
        {
          choices() {
            const i = way.length ? channels[way[way.length - 1]][1] : from;
            if (i === to || !below[i].length) return null;
            return below[i].filter((e) => leads[channels[e][1]]);
          },
          play: (e) => void way.push(e),
          undo: () => void way.pop(),
          answer: () => way.slice(),
        },
        limit,
        Math.max(200, limit * 40),
      ).list;
    },
    spots(o = {}) {
      const aside = o.aside ?? 0.4;
      const gap = o.gap ?? aside * 2;
      const clear = o.clear ?? aside;
      const each = o.each ?? 1;
      const lines = channels.map(([a, b]): Point[] => [at[a], at[b]]);
      const near = (p: Point, q: readonly [number, number]) =>
        (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]) < gap * gap;
      const out: RiverSpot[] = [];
      const tries = each > 1 ? [0.5, 0.35, 0.65, 0.25, 0.75] : [0.5, 0.4, 0.6, 0.3, 0.7];
      for (const e of o.channels ?? net.edges) {
        let placed = 0;
        for (const share of tries) {
          let best: RiverSpot | null = null;
          let room = -1;
          for (const side of [1, -1] as const) {
            const p = alongPath(lines[e], share, side * aside);
            const b = o.bounds;
            if (b && (p[0] < b[0] || p[1] < b[1] || p[0] > b[2] || p[1] > b[3])) continue;
            if (o.taken?.some((q) => near(p, q)) || out.some((s) => near(p, s.at))) continue;
            let least = aside * 3;
            for (const f of net.edges) {
              if (f !== e) least = Math.min(least, distanceToPath(p, lines[f], false));
              if (least < clear) break;
            }
            if (least >= clear && least > room) {
              room = least;
              best = { channel: e, at: [riverRound(p[0]), riverRound(p[1])], side };
            }
          }
          if (best) {
            out.push(best);
            if (++placed >= each) break;
          }
        }
      }
      return out;
    },
  };
}

export interface RiverOptions {
  /** Steps from spring to mouth. Every way down has this many channels. Defaults to 6. */
  length?: number;
  /** Most points side by side. Defaults to 3. */
  width?: number;
  /** How many springs. Defaults to 1. */
  springs?: number;
  /** How many mouths. Defaults to 1. */
  mouths?: number;
  /** How readily channels fork, from 0 to 1. Defaults to 0.5. */
  branching?: number;
  /** How readily channels rejoin, from 0 to 1. Defaults to 0.4. */
  rejoining?: number;
  /** How many forks to aim for. `makeRiver` keeps the closest of a few tries. */
  forks?: number;
  /**
   * Puts exactly `length` forks on every way down, for a journey with the
   * same number of choices whichever way it goes. Defaults to two mouths.
   */
  even?: boolean;
  /**
   * Makes a journey from one spring to two mouths where every choice counts.
   * Each point on the way forks in two, both mouths stay in reach from every
   * fork, and the two ways out of a fork never meet again at once. `length`
   * is then the most forks on a way down, at least 4. `true` takes the usual
   * settings.
   */
  journey?: boolean | JourneyOptions;
  /** How unevenly points sit, from 0 for a tidy lattice to 1. Defaults to 0.5. */
  wobble?: number;
  /** The way water flows. Defaults to `down`. */
  toward?: 'down' | 'up' | 'left' | 'right';
  /** The area to fit the points in. By default neighbors sit about 1 apart. */
  bounds?: Bounds;
}

/** How a `journey` river runs. */
export interface JourneyOptions {
  /**
   * Fewest forks on any way down. At most about half of `length` plus one can
   * be met. Defaults to half of `length`.
   */
  shortest?: number;
  /** How often an outer channel runs straight to its mouth, from 0 to 1. Defaults to 0.5. */
  exits?: number;
  /** Leans those early exits toward one mouth, from -1 to 1. Defaults to 0. */
  lean?: number;
  /** How often a channel runs on a while without forking, from 0 to 1. Defaults to 0.5. */
  skips?: number;
}

function riverJourney(random: Random, o: RiverOptions): River {
  const plan = { ...(o.journey === true ? {} : (o.journey as JourneyOptions)) };
  const want = { ...plan, length: Math.max(4, Math.min(16, Math.round(o.length ?? 6))) };
  let made: Journey | null = null;
  for (let t = 0; t < 20 && !made; t++) made = buildJourney(want, random);
  const { forks, length } = made ?? plainJourney(want);
  const toward = o.toward ?? 'down';
  const flat = toward === 'left' || toward === 'right';
  const [l, t, r, b] = o.bounds ?? [0, 0, flat ? length : 3, flat ? 3 : length];
  const place = (x: number, row: number): [number, number] => {
    const u = x / 100;
    const v = row / length;
    const along = toward === 'up' || toward === 'left' ? 1 - v : v;
    const side = toward === 'up' || toward === 'right' ? 1 - u : u;
    return [
      riverRound(l + (r - l) * (flat ? along : side)),
      riverRound(t + (b - t) * (flat ? side : along)),
    ];
  };
  const channels: [number, number][] = [];
  const bends: [number, number][][] = [];
  forks.forEach((f, i) => {
    f.down.forEach((d, k) => {
      channels.push([i, d]);
      bends.push((f.via?.[k] ?? []).map(([x, row]) => place(x, row)));
    });
  });
  return { at: forks.map((f) => place(f.x, f.row)), channels, bends };
}

type Links = [number, number][];

/** Links `m` points to the next row without crossing, returning the links and the size of that row. */
function riverStep(
  random: Random,
  m: number,
  lo: number,
  hi: number,
  branching: number,
  rejoining: number,
): { links: Links; n: number } {
  // 0 goes on, 1 forks, 2 joins the next point, 3 forks and joins the next point.
  const ops: number[] = [];
  let n = 0;
  for (let k = 0; k < m; k++) {
    const fork = random.next() < branching;
    const join = k < m - 1 && random.next() < rejoining;
    const op = (fork ? 1 : 0) + (join ? 2 : 0);
    ops.push(op);
    n += op === 1 ? 2 : op === 2 ? 0 : 1;
  }
  const size = (op: number) => (op === 1 ? 2 : op === 2 ? 0 : 1);
  // Bends single choices until the row fits.
  const order = random.shuffle(ops.map((_, k) => k));
  for (let pass = 0; pass < 2; pass++)
    for (const k of order) {
      const was = ops[k];
      let op = was;
      if (n < lo) op = was === 2 ? (pass ? 1 : 3) : was === 0 ? 1 : was === 3 && pass ? 1 : was;
      else if (n > hi)
        op = was === 1 ? 0 : was === 0 && k < m - 1 ? 2 : was === 3 && pass ? 2 : was;
      n += size(op) - size(was);
      ops[k] = op;
    }
  const links: Links = [];
  let c = 0;
  for (let k = 0; k < m; k++) {
    const op = ops[k];
    links.push([k, c]);
    if (op & 1) links.push([k, ++c]);
    if (!(op & 2)) c++;
  }
  return { links, n: c };
}

/** Links every one of `m` points to two neighbors among `n`, which is more than `m`. */
function riverBraid(random: Random, m: number, n: number): Links {
  const links: Links = [];
  let s = 0;
  for (let k = 0; k < m; k++) {
    if (k > 0) {
      const left = m - 1 - k;
      const lo = Math.max(1, n - 2 - s - 2 * left);
      const hi = Math.min(2, n - 2 - s - left);
      s += random.int(lo, hi);
    }
    links.push([k, s], [k, s + 1]);
  }
  return links;
}

/** Gathers `m` points into `n` fewer ones, keeping their order. */
function riverGather(random: Random, m: number, n: number): Links {
  const sizes: number[] = new Array(n).fill(1);
  for (let extra = m - n; extra > 0; extra--) {
    const low = Math.min(...sizes);
    const open = sizes.map((_, k) => k).filter((k) => sizes[k] <= low + 1);
    sizes[random.pick(open)]++;
  }
  const links: Links = [];
  sizes.forEach((size, c) => {
    for (let k = 0; k < size; k++) links.push([links.length, c]);
  });
  return links;
}

/**
 * Makes a river that runs down a valley, forking and rejoining without ever
 * crossing itself. Keep the result in state and read it with `riverNet`.
 * Wrap the call in `generate` to insist on a shape.
 */
export function makeRiver(random: Random, o: RiverOptions = {}): River {
  if (o.journey) return riverJourney(random, o);
  const even = !!o.even;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
  const springs = clamp(o.springs ?? 1, 1, 12);
  const mouths = clamp(o.mouths ?? (even ? 2 : 1), 1, 12);
  const width = clamp(o.width ?? 3, Math.max(springs, mouths), 12);
  // Long enough to widen from the springs and narrow to the mouths.
  let least = 1;
  while (springs * 2 ** least < mouths || (!even && mouths * 2 ** least < springs)) least++;
  const length = clamp(o.length ?? 6, least, even ? 20 : 60);
  let branching = o.branching ?? 0.5;
  const rejoining = o.rejoining ?? 0.4;

  const build = () => {
    const rows = [springs];
    const steps: Links[] = [];
    let forks = 0;
    for (let r = 0; r < length; r++) {
      const m = rows[rows.length - 1];
      const left = length - r - 1;
      const reach = 2 ** Math.min(left, 10);
      const lo = Math.max(1, Math.ceil(mouths / reach));
      const hi = Math.min(width, mouths * reach);
      let links: Links;
      let n: number;
      if (even) {
        // Every point forks. Where the valley must narrow again, the branches gather.
        const wide = Math.max(m + 1, Math.min(2 * m, Math.max(lo, m + 1 + random.int(0, 1))));
        const cap = Math.max(2, width);
        let want = left ? wide : mouths;
        if (left && wide > cap) want = Math.max(lo, Math.min(wide, cap - random.int(0, 1)));
        else if (left && wide > 2 && random.next() < rejoining * 0.5) want = Math.max(lo, wide - 1);
        rows.push(wide);
        steps.push(riverBraid(random, m, wide));
        forks += m;
        if (want < wide) {
          rows.push(want);
          steps.push(riverGather(random, wide, want));
        }
        continue;
      } else {
        ({ links, n } = riverStep(random, m, lo, hi, branching, rejoining));
        forks += links.length - m;
      }
      rows.push(n);
      steps.push(links);
    }
    return { rows, steps, forks };
  };

  let made = build();
  if (o.forks !== undefined && !even)
    for (let t = 0; t < 12 && made.forks !== o.forks; t++) {
      branching = Math.max(0, Math.min(1, branching + (made.forks < o.forks ? 0.1 : -0.1)));
      const next = build();
      if (Math.abs(next.forks - o.forks) < Math.abs(made.forks - o.forks)) made = next;
    }

  // Lays each row out across the valley, near the points that feed it.
  const { rows, steps } = made;
  const span = Math.max(...rows);
  const wobble = Math.max(0, Math.min(1, o.wobble ?? 0.5));
  const sway = () => (random.next() - 0.5) * wobble;
  const xs: number[][] = [Array.from({ length: springs }, (_, k) => ((k + 0.5) / springs) * span)];
  const depth = steps.length;
  for (let r = 0; r < depth; r++) {
    const n = rows[r + 1];
    const sum = new Array(n).fill(0);
    const count = new Array(n).fill(0);
    for (const [a, b] of steps[r]) {
      sum[b] += xs[r][a];
      count[b]++;
    }
    const gap = span / n;
    const row: number[] = [];
    for (let k = 0; k < n; k++) {
      const even = (k + 0.5) * gap;
      const fed = sum[k] / count[k];
      row.push(even + (fed - even) * 0.35 * wobble + sway() * 0.5 * Math.min(gap, 1.5));
    }
    const apart = Math.min(1, gap) * (1 - 0.2 * wobble);
    for (let k = 0; k < n; k++) row[k] = Math.max(row[k], k ? row[k - 1] + apart : 0.5);
    for (let k = n - 1; k >= 0; k--)
      row[k] = Math.min(row[k], k < n - 1 ? row[k + 1] - apart : span - 0.5);
    xs.push(row);
  }
  if (springs === 1) xs[0][0] += sway() * 0.5 * Math.min(span, 1.5);

  const toward = o.toward ?? 'down';
  const flat = toward === 'left' || toward === 'right';
  const across = span - 1;
  const [l, t, r, b] = o.bounds ?? [0, 0, flat ? depth : across, flat ? across : depth];
  const at: [number, number][] = [];
  const first: number[] = [];
  for (let i = 0; i <= depth; i++) {
    first.push(at.length);
    for (let k = 0; k < rows[i]; k++) {
      const u = across > 0 ? (xs[i][k] - 0.5) / across : 0.5;
      const v = (i + (i > 0 && i < depth ? sway() * 0.3 : 0)) / depth;
      const along = toward === 'up' || toward === 'left' ? 1 - v : v;
      // Keeps the first channel on the left bank whichever way water flows.
      const side = toward === 'down' ? 1 - u : toward === 'left' ? 1 - u : u;
      const x = flat ? along : side;
      const y = flat ? side : along;
      at.push([riverRound(l + (r - l) * x), riverRound(t + (b - t) * y)]);
    }
  }
  const channels: [number, number][] = [];
  steps.forEach((links, i) => {
    for (const [a, c] of links) channels.push([first[i] + a, first[i + 1] + c]);
  });
  return { at, channels };
}

// Single streams across a grid.

/** Where a stream may run on a grid. */
export interface StreamGround {
  /** The cell or cells where it may start. Defaults to the top row. */
  from?: number | readonly number[];
  /** The cell or cells where it may end. Defaults to the bottom row. */
  to?: number | readonly number[];
  /** The height of each cell. Water never climbs. By default the land slopes down the board. */
  height?: ArrayLike<number> | ((cell: number) => number);
  /** Whether water may enter a cell. */
  open?(cell: number): boolean;
  /** Keeps the stream from running alongside itself, so its banks stay clear. Defaults to true. */
  apart?: boolean;
}

export interface StreamOptions extends StreamGround {
  /** Cells the stream must pass, in this order. */
  through?: readonly number[];
  /** Fewest and most cells in the stream. */
  length?: readonly [least: number, most: number];
  /** How much it meanders, from 0 for a direct way to 1. Defaults to 0.5. */
  wander?: number;
  /** Most steps to try. Defaults to 2000. */
  nodes?: number;
}

export interface StreamSearch extends StreamGround {
  /** Whether the stream so far may go on into `cell`. */
  allow?(cell: number, stream: readonly number[]): boolean;
  /** Whether a finished stream counts. */
  fits?(stream: readonly number[]): boolean;
}

const streamList = (v: number | readonly number[] | undefined, all: number[]) =>
  v === undefined ? all : typeof v === 'number' ? [v] : v.slice();

/** The neighbors water at `cell` may flow into without climbing. */
export function downhill(g: GridShape, cell: number, o: StreamGround = {}): number[] {
  const h = o.height;
  const of = (i: number) => (h === undefined ? -g.row(i) : typeof h === 'function' ? h(i) : h[i]);
  const here = of(cell);
  return g.neighbors(cell).filter((j) => of(j) <= here && (!o.open || o.open(j)));
}

function streamGround(g: GridShape, o: StreamGround) {
  const ok = (i: number) => g.isCell(i) && (!o.open || o.open(i));
  const row = (r: number) => g.cells.slice(r * g.cols, (r + 1) * g.cols);
  const from = streamList(o.from, row(0)).filter(ok);
  const to = streamList(o.to, row(g.rows - 1)).filter(ok);
  const next = g.cells.map((i) => downhill(g, i, o));
  const back: number[][] = g.cells.map(() => []);
  for (const i of g.cells) for (const j of next[i]) back[j].push(i);
  const up = { size: g.size, neighbors: (i: number) => back[i] };
  const ends = new Uint8Array(g.size);
  for (const i of to) ends[i] = 1;
  const used = new Uint8Array(g.size);
  const touch = new Uint8Array(g.size);
  const apart = o.apart ?? true;
  const mark = (i: number, by: number) => {
    used[i] = by > 0 ? 1 : 0;
    if (apart) for (const j of g.neighbors(i)) touch[j] += by;
  };
  // The cell just left is the only one a new cell may touch.
  const free = (i: number) => !used[i] && (!apart || touch[i] <= 1);
  return {
    from,
    to,
    next,
    ends,
    mark,
    free,
    far: (goals: readonly number[]) => routes(up, goals).steps,
  };
}

/**
 * Winds one stream downhill across a grid and returns its cells from spring
 * to mouth, or null when none fits. `streamRiver` turns it into a `River`.
 */
export function makeStream(random: Random, g: GridShape, o: StreamOptions = {}): number[] | null {
  const s = streamGround(g, o);
  const through = o.through ?? [];
  const legs = [...through.map((i) => s.far([i])), s.far(s.to)];
  const [least, most] = o.length ?? [0, g.size];
  const wander = Math.max(0, Math.min(1, o.wander ?? 0.5));
  const work = budget(o.nodes ?? 2000);
  const starts = random.shuffle(s.from.filter((i) => legs[0][i] >= 0));
  if (!starts.length) return null;
  const last = legs.length - 1;

  const way: number[] = [];
  const stack: { choices: number[]; at: number; leg: number }[] = [];
  const enter = (i: number, leg: number) => {
    while (leg < last && through[leg] === i) leg++;
    way.push(i);
    s.mark(i, 1);
    const far = legs[leg];
    const prev = way.length > 1 ? way[way.length - 2] : -1;
    const done = leg === last && s.ends[i] && way.length >= least;
    const choices: number[] = [];
    if (!done && way.length < most) {
      const slack = o.length ? (least + most) / 2 - way.length - far[i] : wander * 3;
      const keyed: [number, number][] = [];
      for (const j of s.next[i]) {
        if (!s.free(j) || far[j] < 0 || way.length + far[j] > most) continue;
        let k = random.next() * (0.6 + wander * 2);
        const nearer = far[j] < far[i];
        if (nearer) k += slack > 1 ? 0.9 : -0.9;
        if (prev >= 0 && j - i !== i - prev) k += 0.8 - wander * 1.2;
        keyed.push([k, j]);
      }
      keyed.sort((a, b) => a[0] - b[0]);
      for (const [, j] of keyed) choices.push(j);
    }
    stack.push({ choices, at: -1, leg });
    return done;
  };

  for (const start of starts) {
    if (enter(start, 0)) return way;
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (++top.at >= top.choices.length) {
        stack.pop();
        s.mark(way.pop()!, -1);
        continue;
      }
      if (!work.spend()) return null;
      if (enter(top.choices[top.at], top.leg)) return way;
    }
  }
  return null;
}

/**
 * Finds up to `limit` streams that fit, trying at most `nodes` steps. Use it
 * to check that a hidden stream has one answer: `onlySolution(findStreams(g, o))`.
 */
export function findStreams(
  g: GridShape,
  o: StreamSearch = {},
  limit = 2,
  nodes = 3000,
): Solutions<number[]> {
  const s = streamGround(g, o);
  const far = s.far(s.to);
  const way: number[] = [];
  const ok = (j: number) => far[j] >= 0 && s.free(j) && (!o.allow || o.allow(j, way));
  return solutions<number[], number>(
    {
      choices() {
        if (!way.length) return s.from.filter(ok);
        const i = way[way.length - 1];
        if (s.ends[i]) return !o.fits || o.fits(way) ? null : [];
        return s.next[i].filter(ok);
      },
      play(i) {
        way.push(i);
        s.mark(i, 1);
      },
      undo() {
        s.mark(way.pop()!, -1);
      },
      answer: () => way.slice(),
    },
    limit,
    nodes,
  );
}

const streamDir = (g: GridShape, a: number, b: number): Dir => [
  Math.sign(g.row(b) - g.row(a)),
  Math.sign(g.col(b) - g.col(a)),
];
/** The direction to the right of `d`. */
const streamRight = (d: Dir): Dir => [d[1], -d[0] || 0];

/** The cells where a stream runs straight through, with the way it flows there. */
export function streamStraights(
  g: GridShape,
  stream: readonly number[],
): { cell: number; dir: Dir }[] {
  const out: { cell: number; dir: Dir }[] = [];
  for (let k = 1; k < stream.length - 1; k++) {
    const a = streamDir(g, stream[k - 1], stream[k]);
    const b = streamDir(g, stream[k], stream[k + 1]);
    if (a[0] === b[0] && a[1] === b[1]) out.push({ cell: stream[k], dir: a });
  }
  return out;
}

/** A cell of land touching a stream. */
export interface StreamSide {
  cell: number;
  /** The cell of the stream it touches. */
  water: number;
  /** The step from `cell` into the water. */
  dir: Dir;
  /** -1 on the left bank and 1 on the right, facing downstream. */
  side: -1 | 1;
}

/** Every place where land touches the side of a stream. A cell in a bend may appear twice. */
export function streamSides(g: GridShape, stream: readonly number[]): StreamSide[] {
  const wet = new Uint8Array(g.size);
  for (const i of stream) wet[i] = 1;
  const out: StreamSide[] = [];
  for (let k = 0; k < stream.length; k++) {
    const i = stream[k];
    const ways: Dir[] = [];
    if (k > 0) ways.push(streamDir(g, stream[k - 1], i));
    if (k < stream.length - 1) {
      const d = streamDir(g, i, stream[k + 1]);
      if (!ways.length || ways[0][0] !== d[0] || ways[0][1] !== d[1]) ways.push(d);
    }
    const seen: number[] = [];
    for (const d of ways) {
      const r = streamRight(d);
      for (const side of [1, -1] as const) {
        const j = g.step(i, [r[0] * side, r[1] * side]);
        if (j < 0 || wet[j] || seen.includes(j)) continue;
        seen.push(j);
        out.push({ cell: j, water: i, dir: [-r[0] * side || 0, -r[1] * side || 0], side });
      }
    }
  }
  return out;
}

/**
 * The bank each cell stands on: -1 left and 1 right facing downstream, 0 for
 * water. Two cells with opposite signs have the stream between them. Where
 * land wraps around a spring inland, each cell takes the nearer bank.
 */
export function streamBanks(g: GridShape, stream: readonly number[]): number[] {
  const bank: number[] = new Array(g.size).fill(0);
  const wet = new Uint8Array(g.size);
  for (const i of stream) wet[i] = 1;
  const queue: number[] = [];
  for (const { cell, side } of streamSides(g, stream))
    if (!bank[cell]) {
      bank[cell] = side;
      queue.push(cell);
    }
  for (let k = 0; k < queue.length; k++)
    for (const j of g.neighbors(queue[k], ORTHO))
      if (!wet[j] && !bank[j]) {
        bank[j] = bank[queue[k]];
        queue.push(j);
      }
  return bank;
}

/** A stream on a grid as a `River`, with one point at the middle of each cell. */
export function streamRiver(g: GridShape, stream: readonly number[]): River {
  return {
    at: stream.map((i) => [g.col(i) + 0.5, g.row(i) + 0.5]),
    channels: stream.slice(1).map((_, k) => [k, k + 1]),
  };
}
