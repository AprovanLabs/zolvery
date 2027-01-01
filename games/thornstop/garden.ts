// A garden where brambles spread one square a turn and one paving stone a turn holds them back.
import { bestOf, type FloodBoard, flood, grid, routes, turnBoard } from 'zolvery';

export const ROWS = 8;
export const COLS = 7;
export const g = grid(ROWS, COLS);
export const BEDS = 6;
export const BED_WORTH = 10;
export const GRASS_WORTH = 1;

export const GRASS = 0;
export const POND = 1;
export const BED = 2;
export const BRAMBLE = 3;
export const STONE = 4;
/** A flower bed the brambles have taken. */
export const LOST = 5;

const NEAR = g.cells.map((i) => g.neighbors(i));
/** The garden's squares with their neighbors worked out once. */
export const BOARD: FloodBoard = { size: g.size, neighbors: (i) => NEAR[i] };

export const open = (v: number) => v === GRASS || v === BED;
export const thorny = (v: number) => v === BRAMBLE || v === LOST;
const worth = (v: number) => (v === BED ? BED_WORTH : v === GRASS ? GRASS_WORTH : 0);

export interface Garden {
  /** What is on each square. */
  cells: number[];
  /** Squares the brambles can still reach, nearest first. Empty once the garden is settled. */
  reach: number[];
  /** Squares the brambles take next. */
  next: number[];
  /** Squares the brambles took on the latest turn. */
  grown: number[];
  /** Points for what is left out of the brambles' reach. */
  safe: number;
}

const brambles = (cells: readonly number[]) => g.cells.filter((i) => thorny(cells[i]));

/** Every square the brambles would take if left alone, nearest first. */
export const reachOf = (cells: readonly number[]) =>
  flood(BOARD, brambles(cells), (i) => open(cells[i]));

/** Points for the flower beds and grass left standing. */
export function tally(cells: readonly number[]) {
  let beds = 0;
  let grass = 0;
  for (const v of cells) {
    if (v === BED) beds++;
    else if (v === GRASS) grass++;
  }
  return { beds, grass, score: beds * BED_WORTH + grass * GRASS_WORTH };
}

/**
 * Whether any stone could still change the score. It can't when no grass is
 * left in reach, or when everything in reach is taken on the next turn: a
 * stone there only covers the grass it would have saved.
 */
function atStake(cells: readonly number[], reach: readonly number[]): boolean {
  let grass = false;
  let deep = false;
  for (const i of reach) {
    if (cells[i] === GRASS) grass = true;
    if (!deep && !NEAR[i].some((j) => thorny(cells[j]))) deep = true;
    if (grass && deep) return true;
  }
  return false;
}

const take = (cells: number[], i: number) => {
  cells[i] = cells[i] === BED ? LOST : BRAMBLE;
};

function settle(cells: number[], grown: number[]): Garden {
  let reach = reachOf(cells);
  if (reach.length && !atStake(cells, reach)) {
    for (const i of reach) take(cells, i);
    grown = grown.concat(reach);
    reach = [];
  }
  let safe = tally(cells).score;
  const next: number[] = [];
  for (const i of reach) {
    safe -= worth(cells[i]);
    if (NEAR[i].some((j) => thorny(cells[j]))) next.push(i);
  }
  return { cells, reach, next, grown, safe };
}

/** The garden before the first stone. */
export const begin = (cells: readonly number[]) => settle(cells.slice(), []);

/** Why a stone can't go on `i`, or '' when it can. */
export function problem(now: Garden, i: unknown): string {
  if (!g.isCell(i)) return 'Pick a square';
  if (!now.reach.length) return 'The brambles have stopped';
  const v = now.cells[i];
  if (v === POND) return 'Ponds already stop brambles';
  if (v === BED) return "You can't pave a flower bed";
  if (v === STONE) return 'That square is already paved';
  if (thorny(v)) return 'The brambles got there first';
  if (!now.reach.includes(i)) return 'That grass is already safe';
  return '';
}

/** Lays one stone, then lets the brambles spread. */
export function pave(now: Garden, i: number): Garden {
  const cells = now.cells.slice();
  cells[i] = STONE;
  const grown = now.next.filter((j) => j !== i);
  for (const j of grown) take(cells, j);
  return settle(cells, grown);
}

export function replay(cells: readonly number[], steps: readonly number[]): Garden {
  let now = begin(cells);
  for (const i of steps) now = pave(now, i);
  return now;
}

// Stored gardens: 56 characters (. grass, ~ pond, * flower bed, x brambles),
// the target score, and a good line of play as one character per square.
const KINDS = '.~*x';
const CODES = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRST';

export interface Stored {
  cells: number[];
  target: number;
  best: number[];
}

export function write({ cells, target, best }: Stored): string {
  return `${cells.map((v) => KINDS[v]).join('')} ${target} ${best.map((i) => CODES[i]).join('')}`;
}

export function read(text: string, way = 0): Stored {
  const [map, target, line] = text.split(' ');
  const turned = turnBoard(g.cells, ROWS, COLS, way);
  const to = g.fill(0);
  turned.forEach((from, i) => {
    to[from] = i;
  });
  return {
    cells: turned.map((from) => KINDS.indexOf(map[from])),
    target: Number(target),
    best: [...line].map((c) => to[CODES.indexOf(c)]),
  };
}

/** Grass a stone could usefully cover. */
export const choices = (now: Garden) => now.reach.filter((i) => now.cells[i] === GRASS);

/**
 * Lays the stone that saves the most at once. When none saves anything, it
 * guards the flower bed the brambles will reach first.
 */
export function quick(now: Garden): number {
  const list = choices(now);
  if (!list.length) return -1;
  const ways = routes(BOARD, brambles(now.cells), { open: (i) => open(now.cells[i]) });
  const bed = now.reach.find((i) => now.cells[i] === BED) ?? -1;
  const near = bed < 0 ? null : routes(BOARD, bed, { open: (i) => open(now.cells[i]) });
  return bestOf(list, (i) => {
    const gain = pave(now, i).safe - now.safe;
    // Shutting the way in to the nearest bed, and otherwise slowing the front.
    const guard = near ? -near.steps[i] : 0;
    return gain * 100 + guard - ways.steps[i] * 0.5;
  })!;
}
