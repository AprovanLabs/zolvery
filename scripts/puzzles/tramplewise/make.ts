// Makes meadows for Tramplewise and judges them by trying every order.
import { generate, type Random, routes, type Strength, scatter } from 'zolvery';
import {
  Field,
  type Ground,
  grassOf,
  gridOf,
  hasty,
  search,
  walk,
} from '../../../games/tramplewise/meadow';
import { joined, obstacles, type Patch } from './obstacles';

interface Level {
  rows: number;
  cols: number;
  animals: number;
  pond: [number, number];
  rocks: number;
  /** Least walk from an animal to its home. */
  walk: number;
  /** Least squares between the best and worst orders, and between best and median. */
  spread: number;
  median: number;
  /** Largest share of orders that reach the best. */
  share: number;
  /** Most animals that can lead a best order. */
  leads: number;
  /** Least squares each hasty player loses. */
  trap: number;
  /** Least animals whose way bends around earlier paths in the best order. */
  bends: number;
}

export const LEVELS: Record<Strength, Level> = {
  easy: {
    rows: 7,
    cols: 7,
    animals: 4,
    pond: [3, 5],
    rocks: 2,
    walk: 5,
    spread: 3,
    median: 2,
    share: 0.17,
    leads: 2,
    trap: 1,
    bends: 1,
  },
  medium: {
    rows: 8,
    cols: 8,
    animals: 6,
    pond: [4, 7],
    rocks: 3,
    walk: 6,
    spread: 8,
    median: 4,
    share: 0.02,
    leads: 2,
    trap: 2,
    bends: 3,
  },
  hard: {
    rows: 9,
    cols: 8,
    animals: 6,
    pond: [5, 8],
    rocks: 3,
    walk: 7,
    spread: 10,
    median: 5,
    share: 0.008,
    leads: 1,
    trap: 3,
    bends: 4,
  },
};

export function layout(level: Strength, random: Random): Ground | null {
  const L = LEVELS[level];
  const g = gridOf(L);
  const patches: Patch<string>[] = [
    { kind: '~', shape: 'blob', size: random.int(L.pond[0], L.pond[1]) },
  ];
  if (level !== 'easy' && random.next() < 0.5)
    patches.push({ kind: '#', shape: 'ridge', size: random.int(4, 5) });
  for (let k = 0; k < L.rocks; k++)
    patches.push({ kind: '#', shape: 'blob', size: random.int(1, 3) });
  const cells = obstacles(g, random, { patches });
  if (!cells) return null;
  const land = cells.map((c) => c ?? '.').join('');
  const open = g.cells.filter((i) => land[i] === '.');
  const apart = (a: number, b: number) =>
    Math.abs(g.row(a) - g.row(b)) + Math.abs(g.col(a) - g.col(b));

  // Homes gather loosely on one side, so that ways run together.
  const side = random.int(0, 3);
  const depth = (i: number) =>
    [g.row(i), g.cols - 1 - g.col(i), g.rows - 1 - g.row(i), g.col(i)][side];
  const span = side % 2 ? g.cols : g.rows;
  const loose = random.next() < 0.4;
  const homes = scatter(random, L.animals, {
    from: open,
    gap: 2,
    apart,
    fits: (i) => loose || depth(i) < span / 2,
  });
  if (homes.length < L.animals) return null;
  const solid = new Set(homes);
  const clear = (i: number) => land[i] === '.' && !solid.has(i);
  if (!joined(g, clear)) return null;

  const starts: number[] = [];
  for (const h of homes) {
    const { steps } = routes(g, h, { open: clear });
    const [s] = scatter(random, 1, {
      from: open,
      gap: 2,
      apart,
      taken: [...homes, ...starts],
      fits: (i) => steps[i] >= L.walk && (loose || depth(i) >= span / 2 - 1),
    });
    if (s === undefined) return null;
    starts.push(s);
    solid.add(s);
  }
  const m = { rows: L.rows, cols: L.cols, land, starts, homes };
  return new Field(m).open() ? m : null;
}

export interface Judged {
  order: number[];
  least: number;
  spread: number;
  median: number;
  share: number;
  leads: number;
  /** Squares lost by sending the shortest way first, and the longest. */
  short: number;
  long: number;
  bends: number;
}

export function judge(m: Ground): Judged {
  const field = new Field(m);
  const counts = new Map<number, number>();
  const lead = new Map<number, number>();
  let total = 0;
  const { least, rest } = search(field, [], (used, first, c) => {
    counts.set(used, (counts.get(used) ?? 0) + c);
    lead.set(first, Math.min(lead.get(first) ?? Infinity, used));
    total += c;
  });
  const values = [...counts.keys()].sort((a, b) => a - b);
  let seen = 0;
  let median = least;
  for (const v of values) {
    seen += counts.get(v)!;
    if (seen * 2 >= total) {
      median = v;
      break;
    }
  }
  const grass = grassOf(m);
  const lost = (o: number[]) => grass - walk(m, o, field).left - least;
  const fresh = field.fresh();
  const { ways } = walk(m, rest, field);
  const bends = rest.filter((a, k) => ways[k].join() !== field.way(fresh, a)!.join()).length;
  return {
    order: rest,
    least,
    spread: values[values.length - 1] - least,
    median: median - least,
    share: counts.get(least)! / total,
    leads: [...lead.values()].filter((v) => v === least).length,
    short: lost(hasty(field)),
    long: lost(hasty(field, true)),
    bends,
  };
}

export const fits = (level: Strength, j: Judged) => {
  const L = LEVELS[level];
  return (
    j.spread >= L.spread &&
    j.median >= L.median &&
    j.share <= L.share &&
    j.leads <= L.leads &&
    Math.min(j.short, j.long) >= L.trap &&
    j.bends >= L.bends
  );
};

const worth = (level: Strength, j: Judged) => {
  const L = LEVELS[level];
  return (
    Math.min(j.spread, L.spread + 2) +
    2 * Math.min(j.median, L.median + 1) +
    2 * Math.min(j.short, L.trap + 1) +
    2 * Math.min(j.long, L.trap + 1) +
    Math.min(j.bends, L.bends + 1) -
    j.leads -
    12 * j.share
  );
};

/** Whether every home and start keeps its distance and every animal has a long enough, open walk. */
function sound(level: Strength, m: Ground): boolean {
  const g = gridOf(m);
  const all = [...m.starts, ...m.homes];
  for (let x = 0; x < all.length; x++) {
    if (m.land[all[x]] !== '.') return false;
    for (let y = 0; y < x; y++)
      if (Math.abs(g.row(all[x]) - g.row(all[y])) + Math.abs(g.col(all[x]) - g.col(all[y])) < 2)
        return false;
  }
  const solid = new Set(m.homes);
  const clear = (i: number) => m.land[i] === '.' && !solid.has(i);
  if (!joined(g, clear)) return false;
  const far = m.homes.every(
    (h, a) => routes(g, h, { open: clear }).steps[m.starts[a]] >= LEVELS[level].walk,
  );
  return far && new Field(m).open();
}

/** The same meadow with one animal or home moved, or two homes swapped. */
function nudge(m: Ground, random: Random): Ground | null {
  const g = gridOf(m);
  const starts = m.starts.slice();
  const homes = m.homes.slice();
  const a = random.int(0, starts.length - 1);
  const kind = random.int(0, 3);
  if (kind === 0) {
    const b = random.int(0, starts.length - 1);
    [homes[a], homes[b]] = [homes[b], homes[a]];
  } else {
    const list = kind === 1 ? homes : starts;
    const to = g.at(g.row(list[a]) + random.int(-2, 2), g.col(list[a]) + random.int(-2, 2));
    if (to < 0) return null;
    list[a] = to;
  }
  return { ...m, starts, homes };
}

/** A fitting meadow, improved a step at a time from a random one, or null. */
export function make(level: Strength, random: Random) {
  const m = generate<Ground | null>(random, { make: (r) => layout(level, r), fallback: null });
  if (!m) return null;
  let now = { m, j: judge(m) };
  let top = worth(level, now.j);
  for (let t = 0; t < 80; t++) {
    if (fits(level, now.j)) break;
    const next = nudge(now.m, random);
    if (!next || !sound(level, next)) continue;
    const j = judge(next);
    const w = worth(level, j) + (fits(level, j) ? 100 : 0);
    if (w >= top) {
      now = { m: next, j };
      top = worth(level, j);
    }
  }
  return fits(level, now.j) ? now : null;
}
