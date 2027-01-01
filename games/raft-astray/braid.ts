// A braided river: one spring whose channels fork and rejoin on the way down
// to two mouths. Every fork has exactly two ways on, each fork can still reach
// both mouths, and no channels cross. The kit's `makeRiver` allows forks whose
// two ways meet again at once, which would make empty choices here.
import { generate, type Random, riverNet } from 'zolvery';

/** One place on the river. */
export interface Fork {
  /** How far downstream, from 0 at the spring. */
  row: number;
  /** Across the valley, from 0 at the left bank to 100 at the right. */
  x: number;
  /** The places the left and right channels lead to. Empty at a mouth. */
  down: number[];
  /** Bends on the way down each channel, as [x, row] pairs. */
  via?: [number, number][][];
}

export interface Braid {
  /** In order downstream and from left to right. The spring is first and the mouths last. */
  forks: Fork[];
  /** Rows below the spring. */
  length: number;
}

export interface BraidOptions {
  /** Forks on the longest way down, at least 4. */
  length: number;
  /** Fewest forks on any way down, fewer than `length`. Defaults to half of `length`. */
  shortest?: number;
  /** How often an outer channel runs straight to its mouth, from 0 to 1. Defaults to 0.5. */
  exits?: number;
  /** Leans those channels toward the left mouth (-1) or the right one (1). Defaults to 0. */
  lean?: number;
  /** How often a channel runs past a row without forking, from 0 to 1. Defaults to 0.5. */
  skips?: number;
}

export interface BraidChoice<T> {
  /** Turns a candidate into what the game keeps, or null to skip it. */
  shape(braid: Braid, random: Random): T | null;
  /** How good a candidate is. The best of `tries` wins. */
  score?(made: T): number;
  tries?: number;
  fallback(braid: Braid): T;
}

/** Where the two mouths stand across the valley. */
const MOUTHS = [22, 78];

interface Slot {
  row: number;
  x: number;
  down: number[];
}

interface Flow {
  from: number;
  side: number;
  root: number;
  deep: number;
  /** The mouth this channel's twin already ran to. */
  twin?: number;
}

/** Ways to split channels into `m` runs of one or two, never joining a fork's own two. */
function splits(f: Flow[], m: number): Flow[][][] {
  const out: Flow[][][] = [];
  const go = (at: number, acc: Flow[][]) => {
    if (acc.length === m) {
      if (at === f.length) out.push(acc);
      return;
    }
    if (at < f.length) go(at + 1, [...acc, [f[at]]]);
    if (at + 1 < f.length && f[at].root !== f[at + 1].root)
      go(at + 2, [...acc, [f[at], f[at + 1]]]);
  };
  go(0, []);
  return out;
}

function build(o: BraidOptions, random: Random | null): Braid | null {
  const length = Math.max(4, o.length);
  const shortest = Math.max(2, Math.min(length - 1, o.shortest ?? Math.ceil(length / 2)));
  const { exits = 0.5, skips = 0.5, lean = 0 } = o;
  const pull = [1 - lean, 1 + lean];
  let tick = 0;
  const roll = (p: number) => (random ? random.next() < p : (tick++ * 7) % 10 < p * 10);
  const sway = (n: number) => (random ? random.int(-n, n) : 0);

  type Step = { l: number; r: number; g: Flow[][]; on: boolean[]; next: Flow[] };
  const leave = (at: number, deep: number): Flow[] =>
    [0, 1].map((side) => ({ from: at, side, root: at, deep: deep + 1 }));
  const order = <T>(l: T[]) => (random ? random.shuffle(l) : l);

  /** Every way to lay out one row below these channels. */
  const steps = (flows: Flow[], row: number, base: number): Step[] => {
    const left = length - row;
    const may = (f: Flow, out: number) => row > 1 && f.deep >= shortest && f.twin !== out;
    const sizes = left === 1 ? [1] : left === 2 ? [2] : [2, 3];
    const out: Step[] = [];
    for (const l of [0, 1])
      for (const r of [0, 1]) {
        const z = flows[flows.length - 1];
        if ((l && !may(flows[0], 0)) || (r && !may(z, 1))) continue;
        const rest = flows
          .slice(l, flows.length - r)
          .map((f) =>
            l && f.root === flows[0].root
              ? { ...f, twin: 0 }
              : r && f.root === z.root
                ? { ...f, twin: 1 }
                : f,
          );
        for (const m of sizes)
          for (const g of splits(rest, m))
            for (let mask = (1 << m) - 1; mask > 0; mask--) {
              const on = g.map((_, i) => !!(mask & (1 << i)));
              if (
                g.some(
                  (c, i) =>
                    !on[i] && (c.length > 1 || left <= 2 || c[0].deep + left - 1 < shortest),
                )
              )
                continue;
              const next = g.flatMap((c, i) =>
                on[i]
                  ? leave(base + i, Math.min(...c.map((f) => f.deep)))
                  : [{ ...c[0], from: base + i, side: 0 }],
              );
              if (left > 2 && (next.length < 3 || next.length > 5)) continue;
              out.push({ l, r, g, on, next });
            }
      }
    return out;
  };

  // Lay rows from the top, stepping back from a dead end.
  let budget = 40;
  const search = (flows: Flow[], row: number, base: number): Step[] | null => {
    if (row === length) return [];
    if (budget-- <= 0) return null;
    const wantL = roll(exits * pull[0]) ? 1 : 0;
    const wantR = roll(exits * pull[1]) ? 1 : 0;
    const pass = roll(skips);
    const miss = (p: Step) =>
      Math.abs(p.l - wantL) + Math.abs(p.r - wantR) + (p.on.every(Boolean) === pass ? 0.5 : 0);
    const all = order(steps(flows, row, base))
      .map((p) => ({ p, v: miss(p) }))
      .sort((a, b) => a.v - b.v);
    for (const { p } of all.slice(0, 3)) {
      const rest = search(p.next, row + 1, base + p.g.length);
      if (rest) return [p, ...rest];
    }
    return null;
  };
  let flows = leave(0, 0);
  const path = search(flows, 1, 1);
  if (!path) return null;

  const slots: Slot[] = [{ row: 0, x: 50 + sway(6), down: [] }];
  const edges: [number, number][] = [[slots[0].x, slots[0].x]];
  const gone = new Map<number, number>();
  let mid = slots[0].x;
  path.forEach((p, k) => {
    const row = k + 1;
    const base = slots.length;
    if (p.l) gone.set(flows[0].from * 2 + flows[0].side, 0);
    const z = flows[flows.length - 1];
    if (p.r) gone.set(z.from * 2 + z.side, 1);
    const m = p.g.length;
    const span = m === 1 ? 0 : m === 2 ? 36 + sway(5) : 58;
    const room = 32 - span / 2;
    mid = Math.max(50 - room, Math.min(50 + room, mid + sway(10)));
    p.g.forEach((g, i) => {
      const x = Math.round(m === 1 ? mid : mid - span / 2 + (span * i) / (m - 1) + sway(3));
      slots.push({ row, x, down: [] });
      for (const f of g) slots[f.from].down[f.side] = base + i;
    });
    edges.push([slots[base].x, slots[base + m - 1].x]);
    flows = p.next;
  });
  for (const f of flows) gone.set(f.from * 2 + f.side, f.side);

  const passes = (i: number) =>
    slots[i].down.length === 1 || (slots[i].down.length === 0 && !gone.has(i * 2 + 1));
  // Places that only pass a channel on become bends.
  const index: number[] = [];
  let n = 0;
  for (let i = 0; i < slots.length; i++) if (!passes(i)) index[i] = n++;
  // Where the first channel down each bank runs. Later ones join it.
  const banks: number[][] = [[], []];
  const forks: Fork[] = [];
  slots.forEach((s, i) => {
    if (passes(i)) return;
    const via: [number, number][][] = [[], []];
    const down = [0, 1].map((side) => {
      let from = i;
      let way = side;
      let out = gone.get(from * 2 + way);
      while (out === undefined) {
        const to = slots[from].down[way];
        if (!passes(to)) return index[to];
        via[side].push([slots[to].x, slots[to].row]);
        from = to;
        way = 0;
        out = gone.get(from * 2);
      }
      const a = slots[from];
      for (let y = a.row + 1; y < length; y++) {
        const t = Math.min(1, ((y - a.row) / (length - a.row)) * 1.6);
        const aim = a.x + (MOUTHS[out] - a.x) * t;
        banks[out][y] ??= Math.round(
          out
            ? Math.min(100, Math.max(edges[y][1] + 18, aim))
            : Math.max(0, Math.min(edges[y][0] - 18, aim)),
        );
        via[side].push([banks[out][y], y]);
      }
      return n + out;
    });
    const f: Fork = { row: s.row, x: s.x, down };
    if (via[0].length || via[1].length) f.via = via;
    forks.push(f);
  });
  for (const x of MOUTHS) forks.push({ row: length, x, down: [] });
  return { forks, length };
}

/** A plain braid that always works. */
export function plainBraid(o: BraidOptions): Braid {
  for (let k = 0; k < 12; k++) {
    const b = build(
      { ...o, length: o.length + (k >> 2), exits: (k % 4) / 3, skips: 1 - (k % 4) / 3, lean: 0 },
      null,
    );
    if (b) return b;
  }
  return build({ length: 7, shortest: 4 }, null)!;
}

/** Makes candidates and keeps the best that `shape` accepts. Options may vary by candidate. */
export function braid<T>(
  random: Random,
  o: BraidOptions | ((random: Random) => BraidOptions),
  c: BraidChoice<T>,
): T {
  const opts = (r: Random) => (typeof o === 'function' ? o(r) : o);
  return generate(random, {
    make: (r) => {
      const b = build(opts(r), r);
      return b && c.shape(b, r);
    },
    score: c.score,
    tries: c.tries ?? 12,
    fallback: () => c.fallback(plainBraid(opts(random))),
  });
}

/**
 * A value for every place, worked back up from the mouths. `mouth` gives
 * each mouth's value by its index from the left, and `join` combines the
 * values below a fork.
 */
export function upstream<T>(
  b: Braid,
  mouth: (index: number) => T,
  join: (below: T[], fork: number) => T,
): T[] {
  const out: T[] = new Array(b.forks.length);
  const first = b.forks.findIndex((f) => !f.down.length);
  for (let i = b.forks.length - 1; i >= 0; i--) {
    const down = b.forks[i].down;
    out[i] = down.length ? join([out[down[0]], out[down[1]]], i) : mouth(i - first);
  }
  return out;
}

/** The same river as a kit `RiverNet`. Channel `2 * fork` goes left and the next goes right. */
export const netOf = (b: Braid) =>
  riverNet({
    at: b.forks.map((f) => [f.x, f.row]),
    channels: b.forks.flatMap((f, i) => f.down.map((d): [number, number] => [i, d])),
  });
