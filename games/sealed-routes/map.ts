// Maps for Sealed Routes: towns on a loose lattice, split by a river or a
// ridge that two long roads cross.
import {
  distanceToPath,
  divideNet,
  edgeNet,
  forTable,
  generate,
  type Point,
  placeNames,
  type Random,
} from 'zolvery';

/** [from, to, length]. A short road is 1 long and a long road 2. */
export type Road = [number, number, number];

/** The river or ridge across a map. */
export interface Divide {
  kind: 'river' | 'ridge';
  /** Its course from left to right, in the same units as the towns. */
  line: Point[];
  /** The side of each town: 0 above the divide, 1 below. */
  side: number[];
}

export interface Atlas {
  /** Towns in hundredths of a road. */
  towns: Point[];
  names: string[];
  roads: Road[];
  divide: Divide;
}

interface Size {
  rows: number[];
  /** Roads on the finished map. */
  roads: number;
  /** Long roads, the two crossings included. */
  longs: number;
  /** Fewest pairs of towns fit to deal. */
  pairs: number;
  /** How tall the map is drawn. */
  tall: number;
}

const SIZES: Record<number, Size> = {
  2: {
    rows: [4, 3, 4, 3, 4],
    roads: 31,
    longs: 11,
    pairs: 30,
    tall: 0.95,
  },
  3: {
    rows: [4, 4, 4, 4, 4, 4],
    roads: 46,
    longs: 13,
    pairs: 50,
    tall: 0.85,
  },
  4: {
    rows: [4, 4, 4, 4, 4, 4],
    roads: 45,
    longs: 13,
    pairs: 50,
    tall: 0.85,
  },
};

const ROW = 0.87;
/** Room between the middle of the divide and the towns on its banks. */
const BANK = 0.46;
/** Longest town name that fits on a phone. */
export const LONGEST = 7;

const HEADS =
  'Ash Bel Bram Cal Cor Dun Elm Esk Fal Fen Gar Hal Iver Kel Lang Lin Mar Mor Oak Pen Red Ros Sel Tam Ver Wes Wyn Yar'.split(
    ' ',
  );
/** Name endings for towns at a crossing, on a bank, and inland. */
const TAILS = {
  river: [
    ['ford', 'weir'],
    ['mere', 'bank', 'well', 'burn'],
  ],
  ridge: [
    ['gate', 'gap', 'way'],
    ['fell', 'tor', 'holm', 'shaw'],
  ],
};
const INLAND = ['dale', 'wick', 'by', 'ham', 'ley', 'ton', 'wood', 'moor', 'vale'];

function nameTowns(random: Random, kind: Divide['kind'], where: number[]): string[] {
  const names = where.map(() => '');
  const taken: string[] = [];
  [...TAILS[kind], INLAND].forEach((tails, k) => {
    const towns = where.flatMap((w, i) => (w === k ? [i] : []));
    // Each group starts from its own share of first syllables.
    const heads = random.shuffle(HEADS.filter((h) => !taken.some((t) => t.startsWith(h))));
    const made = placeNames(random, towns.length, {
      heads: heads.length >= towns.length ? heads : HEADS,
      tails,
      longest: LONGEST,
      taken,
    });
    towns.forEach((i, j) => {
      names[i] = made[j];
      taken.push(made[j]);
    });
  });
  return names;
}

const gap = (a: Point, b: Point) => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
};

/** Height of the divide at `x`. */
export function levelAt(line: readonly Point[], x: number): number {
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1];
    const b = line[k];
    if (x <= b[0] || k === line.length - 1) {
      const t = Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0])));
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return line[0][1];
}

/** Whether a route between towns `a` and `b` crosses the divide. */
export const crosses = (d: Divide, a: number, b: number) => d.side[a] !== d.side[b];

function lattice(rows: number[], random: Random, tilt: number) {
  const wide = Math.max(...rows);
  const even = rows.every((n) => n === wide);
  const flip = random.int(0, 1);
  const at: Point[] = [];
  rows.forEach((n, r) => {
    // Rows of the same length take turns shifting half a step.
    const off = even ? ((r + flip) % 2) * 0.5 : (wide - n) / 2;
    for (let c = 0; c < n; c++) {
      const x = c + off;
      at.push([x, r * ROW + (tilt * (x - wide / 2)) / wide]);
    }
  });
  const links: [number, number][] = [];
  for (let i = 0; i < at.length; i++)
    for (let j = i + 1; j < at.length; j++) if (gap(at[i], at[j]) < 1.2) links.push([i, j]);
  return { at, links };
}

/** How many towns may lie above the divide: whole rows near the middle. */
function splits(rows: number[]): number[] {
  const total = rows.reduce((a, b) => a + b, 0);
  const out: number[] = [];
  let sum = 0;
  for (const n of rows) {
    sum += n;
    if (sum >= total * 0.33 && sum <= total * 0.67) out.push(sum);
  }
  return out;
}

function build(size: Size, random: Random, loose: boolean): Atlas | null {
  const { rows } = size;
  const { at, links } = lattice(rows, random, loose ? (random.next() - 0.5) * 0.6 : 0);
  const net = edgeNet(at, links);
  const options = splits(rows);
  const cut = divideNet(random, net, {
    lay: 'across',
    crossings: 2,
    wander: loose ? 0.5 : 0,
    share: (loose ? random.pick(options) : options[0]) / at.length,
  });
  if (!cut) return null;
  const { side, line } = cut;
  const ends = cut.crossings.flatMap((e) => links[e]);
  if (new Set(ends).size < ends.length) return null;
  const mid = (e: number) => (at[links[e][0]][0] + at[links[e][1]][0]) / 2;
  if (loose && mid(cut.crossings[1]) - mid(cut.crossings[0]) < 1.4) return null;

  // Thin out the busiest towns.
  const closed = new Set(cut.closed);
  const spans = new Set(cut.crossings);
  let open = net.edges.filter((e) => !closed.has(e));
  const deg = at.map(() => 0);
  for (const e of open) for (const i of links[e]) deg[i]++;
  // Level roads go first and stay short, since name tags crowd them.
  const level = (a: number, b: number) => Math.abs(at[a][1] - at[b][1]) < ROW / 2;
  const order = () =>
    open
      .map((e) => ({ e, k: random.next() + (level(...links[e]) ? 0.5 : 0) }))
      .sort((p, q) => q.k - p.k)
      .map((p) => p.e);
  for (const least of [3, 2])
    for (const e of order()) {
      if (open.length <= size.roads) break;
      const [a, b] = links[e];
      if (spans.has(e) || deg[a] <= least || deg[b] <= least) continue;
      const rest = open.filter((f) => f !== e);
      if (
        least < 3 &&
        edgeNet(
          at,
          rest.map((f) => links[f]),
        ).groups(() => true).length > 1
      )
        continue;
      open = rest;
      deg[a]--;
      deg[b]--;
    }
  if (deg.some((d) => d < 2)) return null;

  // Crossings are long, so taking one costs a whole turn.
  const roads: Road[] = open.map((e) => [links[e][0], links[e][1], spans.has(e) ? 2 : 1]);
  const longAt = at.map(() => 0);
  for (const i of ends) longAt[i]++;
  let longs = spans.size;
  const sloped = random
    .shuffle(roads)
    .sort((p, q) => Number(level(p[0], p[1])) - Number(level(q[0], q[1])));
  for (const r of sloped) {
    if (longs >= size.longs) break;
    if (r[2] === 2 || longAt[r[0]] >= 2 || longAt[r[1]] >= 2) continue;
    if (longAt[r[0]] >= deg[r[0]] - 1 || longAt[r[1]] >= deg[r[1]] - 1) continue;
    r[2] = 2;
    longAt[r[0]]++;
    longAt[r[1]]++;
    longs++;
  }

  // Part the banks to make room for the divide.
  const way = (i: number) => (side[i] ? 1 : -1);
  let room = 0;
  at.forEach((p, i) => {
    room = Math.max(room, BANK - (p[1] - levelAt(line, p[0])) * way(i));
  });
  if (loose && room > 0.45) return null;
  const pos = at.map(
    ([x, y], i): Point => [
      x + (random.next() - 0.5) * 0.14,
      y + (room + 0.04) * way(i) + (random.next() - 0.5) * 0.1,
    ],
  );
  // Loosen the lattice, stretching long roads a little.
  for (let k = 0; k < 12; k++) {
    for (const [a, b, n] of roads) {
      if (side[a] !== side[b]) continue;
      const dx = pos[b][0] - pos[a][0];
      const dy = pos[b][1] - pos[a][1];
      const d = gap(pos[a], pos[b]);
      const push = ((n === 2 ? 1.2 : 0.97) - d) * 0.12;
      pos[a][0] -= (dx / d) * push;
      pos[a][1] -= (dy / d) * push;
      pos[b][0] += (dx / d) * push;
      pos[b][1] += (dy / d) * push;
    }
    pos.forEach((p, i) => {
      const d = (p[1] - levelAt(line, p[0])) * way(i);
      if (d < BANK) p[1] += (BANK - d) * way(i);
    });
    // Center each crossing on the divide.
    for (const e of cut.crossings) {
      const [a, b] = links[e];
      const m = (pos[a][1] + pos[b][1]) / 2 - levelAt(line, (pos[a][0] + pos[b][0]) / 2);
      pos[a][1] -= m;
      pos[b][1] -= m;
    }
  }
  if (loose) {
    for (const p of pos) if (distanceToPath(p, line, false) < BANK * 0.8) return null;
    for (const [a, b] of roads) {
      if (side[a] !== side[b]) continue;
      const m: Point = [(pos[a][0] + pos[b][0]) / 2, (pos[a][1] + pos[b][1]) / 2];
      if (distanceToPath(m, line, false) < 0.28) return null;
    }
  }

  const x0 = Math.min(...pos.map((p) => p[0]));
  const y0 = Math.min(...pos.map((p) => p[1]));
  const fix = ([x, y]: Point): Point => [
    Math.round((x - x0) * 100),
    Math.round((y - y0) * 100 * size.tall),
  ];
  const kind = random.int(0, 1) ? 'ridge' : 'river';
  const where = pos.map((p, i) =>
    ends.includes(i) ? 0 : Math.abs(p[1] - levelAt(line, p[0])) < 1 ? 1 : 2,
  );
  return {
    towns: pos.map(fix),
    names: nameTowns(random, kind, where),
    roads,
    divide: { kind, line: line.map(fix), side },
  };
}

/**
 * A new map for a table. `pairs` counts the routes a map offers. When no
 * loose map fits, a plain one with a straight divide stands in.
 */
export function makeMap(seats: number, random: Random, pairs: (m: Atlas) => number): Atlas {
  const size = forTable(SIZES, seats);
  return generate<Atlas>(random, {
    tries: 20,
    make: (r) => build(size, r, true),
    playable: (m) => pairs(m) >= size.pairs,
    fallback: () => plainMap(seats, random),
  });
}

/** A map with a straight divide. */
export function plainMap(seats: number, random: Random): Atlas {
  const size = forTable(SIZES, seats);
  return generate<Atlas>(random, {
    make: (r) => build(size, r, false),
    fallback: () => {
      throw new Error('No map fits this table');
    },
  });
}
