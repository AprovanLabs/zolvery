// Generated ground for a duel on a grid: a winding stream, patches of rock,
// and prizes spread fairly between the two ends. The game reads only what
// `makeField` returns.

import { flood, type GridShape, generate, grid, type Random, routes, scatter } from 'zolvery';

/** Steps between two cells of `b` without diagonals. */
export const walk = (b: GridShape, x: number, y: number) =>
  Math.abs(b.row(x) - b.row(y)) + Math.abs(b.col(x) - b.col(y));

/**
 * A channel one cell wide that winds across a grid from one edge to the
 * opposite one, in order. `upright` runs it from top to bottom, otherwise
 * from left to right. `bend` from 0 to 1 sets how readily it swerves.
 */
export function channel(b: GridShape, random: Random, upright: boolean, bend = 0.5): number[] {
  const length = upright ? b.rows : b.cols;
  const width = upright ? b.cols : b.rows;
  const cell = (along: number, across: number) =>
    upright ? b.at(along, across) : b.at(across, along);
  const lo = 1;
  const hi = width - 2;
  const inward = (x: number) => (x * 2 < width - 1 ? 1 : -1);
  let across = random.int(lo, hi);
  let way = inward(across);
  let straight = random.int(0, 1);
  const out = [cell(0, across)];
  for (let along = 1; along < length; along++) {
    out.push(cell(along, across));
    straight++;
    // Two straight cells between bends keep the channel from folding onto itself.
    if (along === length - 1 || straight < 2) continue;
    if (straight < 3 && random.next() >= bend) continue;
    if (random.next() < 0.25) way = -way;
    const room = way > 0 ? hi - across : across - lo;
    if (room < 2) way = inward(across);
    const n = random.int(1, 3);
    for (let k = 0; k < n && across + way >= lo && across + way <= hi; k++) {
      across += way;
      out.push(cell(along, across));
    }
    way = -way;
    straight = 0;
  }
  return out;
}

/** Grows a compact patch of up to `size` cells from `seed` over cells `free` accepts. */
export function patch(
  b: GridShape,
  random: Random,
  seed: number,
  size: number,
  free: (cell: number) => boolean,
): number[] {
  const out = [seed];
  while (out.length < size) {
    const edge: number[] = [];
    for (const i of out)
      for (const j of b.neighbors(i)) {
        if (out.includes(j) || !free(j)) continue;
        edge.push(j);
        // Cells that touch the patch twice keep it round.
        if (b.neighbors(j).filter((k) => out.includes(k)).length > 1) edge.push(j, j);
      }
    if (!edge.length) break;
    out.push(random.pick(edge));
  }
  return out;
}

/** Every connected area of cells that `inside` accepts. */
export function areas(b: GridShape, inside: (cell: number) => boolean): number[][] {
  const seen = new Uint8Array(b.size);
  const out: number[][] = [];
  for (const i of b.cells) {
    if (seen[i] || !inside(i)) continue;
    const area = [i, ...flood(b, i, inside)];
    for (const j of area) seen[j] = 1;
    out.push(area);
  }
  return out;
}

// The field of this game.

export const SNOW = 0;
export const ROCK = 1;
export const STREAM = 2;
export const PRIZES = 5;

export const g = grid(9, 8);

export interface Field {
  /** `SNOW`, `ROCK`, or `STREAM` for each cell of `g`. */
  ground: number[];
  /** The cells of the stream in the order it flows. */
  stream: number[];
  /** Where the prizes lie, all on snow. */
  prizes: number[];
  /** The cells each side may start on. Side 0 starts at the bottom. */
  homes: number[][];
}

const apart = (x: number, y: number) => walk(g, x, y);
/** How much nearer side 0's end is to a cell than side 1's. */
const lean = (i: number) => 2 * g.row(i) - (g.rows - 1);
// Side 1 moves second, so it starts one row further in.
const homes = () => [g.cells.slice(-g.cols), g.cells.slice(g.cols, 2 * g.cols)];

function make(random: Random): Field | null {
  const ground = g.fill(SNOW);
  const stream = channel(g, random, random.next() < 0.65, 0.3 + random.next() * 0.4);
  for (const i of stream) ground[i] = STREAM;

  // Patches keep a cell of snow between them, so each is a hiding place of its own.
  const free = (i: number) => ground[i] === SNOW && g.neighbors(i).every((j) => ground[j] === SNOW);
  const want = random.int(12, 16);
  let laid = 0;
  for (const seed of scatter(random, 9, { from: g.cells, gap: 3, apart, fits: free })) {
    if (laid >= want) break;
    if (!free(seed)) continue;
    const grown = patch(g, random, seed, Math.min(random.int(3, 5), want - laid + 1), free);
    if (grown.length < 2) continue;
    for (const i of grown) ground[i] = ROCK;
    laid += grown.length;
  }

  // One prize on the middle row and two pairs, each pair as far from either end.
  const open = g.cells.filter((i) => ground[i] === SNOW);
  const mid = open.filter((i) => lean(i) === 0 && g.col(i) > 0 && g.col(i) < g.cols - 1);
  if (!mid.length) return null;
  const prizes = [random.pick(mid)];
  const clear = (i: number) => prizes.every((p) => apart(p, i) >= 4);
  for (let pair = 0; pair < 2; pair++) {
    const lows = random.shuffle(open.filter((i) => lean(i) >= 2 && lean(i) <= 4 && clear(i)));
    let placed = false;
    for (const low of lows.slice(0, 10)) {
      const aim = g.size - 1 - low;
      const highs = open.filter(
        (i) => lean(i) === -lean(low) && apart(i, aim) <= 2 && clear(i) && apart(i, low) >= 4,
      );
      if (!highs.length) continue;
      prizes.push(low, random.pick(highs));
      placed = true;
      break;
    }
    if (!placed) return null;
  }
  return { ground, stream, prizes, homes: homes() };
}

/** Whether a field gives both sides a fair hunt with cover never far off. */
export function playable(f: Field): boolean {
  if (f.prizes.length !== PRIZES || f.prizes.some((p) => f.ground[p] !== SNOW)) return false;
  const cover = g.cells.filter((i) => f.ground[i] !== SNOW);
  if (cover.length < 22 || cover.length > 32) return false;
  let balance = 0;
  for (const i of cover) balance += Math.sign(lean(i));
  if (Math.abs(balance) > 4) return false;
  if (areas(g, (i) => f.ground[i] === ROCK).length < 3) return false;
  return routes(g, cover).steps.every((d) => d <= 4);
}

/** Prefers a mix of sheltered and exposed prizes, shared evenly. */
function score(f: Field): number {
  const near = routes(
    g,
    g.cells.filter((i) => f.ground[i] !== SNOW),
  ).steps;
  const d = f.prizes.map((p) => near[p]);
  return new Set(d).size * 2 - Math.abs(d[1] - d[2]) - Math.abs(d[3] - d[4]);
}

const KNOWN = [
  '...#.~..',
  '..##.~..',
  '.....~~.',
  '.#....~.',
  '##....~.',
  '.....~~.',
  '.....~.#',
  '..##.~##',
  '..#..~..',
];

export function knownField(): Field {
  const ground = KNOWN.join('')
    .split('')
    .map((c) => (c === '#' ? ROCK : c === '~' ? STREAM : SNOW));
  return {
    ground,
    stream: [5, 13, 21, 22, 30, 38, 46, 45, 53, 61, 69],
    prizes: [g.at(4, 3), g.at(6, 1), g.at(2, 7), g.at(6, 4), g.at(2, 3)],
    homes: homes(),
  };
}

/** A fresh field for one match. */
export function makeField(random: Random): Field {
  return generate(random, { make, playable, score, tries: 12, enough: 5, fallback: knownField });
}
