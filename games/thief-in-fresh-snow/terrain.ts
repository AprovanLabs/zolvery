// Generated ground for a duel on a grid: a winding stream, patches of rock,
// and prizes spread fairly between the two ends. The game reads only what
// `makeField` returns.

import {
  type GridShape,
  generate,
  grid,
  landmasses,
  makeBarrier,
  makeLandforms,
  type Random,
  routes,
} from 'zolvery';

/** Steps between two cells of `b` without diagonals. */
export const walk = (b: GridShape, x: number, y: number) =>
  Math.abs(b.row(x) - b.row(y)) + Math.abs(b.col(x) - b.col(y));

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
  const stream = makeBarrier(random, g, {
    lay: random.next() < 0.65 ? 'down' : 'across',
    wander: 0.5 + random.next() * 0.4,
  })!.line;
  // Patches keep a cell of snow between them, so each is a hiding place of its own.
  const made = makeLandforms(random, g, {
    ground: SNOW,
    taken: stream,
    joined: false,
    forms: [{ kind: ROCK, size: [3, 5], cover: random.int(12, 16), optional: true }],
  })!;
  const ground = made.tiles;
  for (const i of stream) ground[i] = STREAM;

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
  if (landmasses(g, (i) => f.ground[i] === ROCK).length < 3) return false;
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
