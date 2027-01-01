// A garden where brambles spread one square a turn and one paving stone a turn holds them back.
import { bestOf, type FloodBoard, flood, grid, routes, turnBoard } from 'zolvery';

export const ROWS = 10;
export const COLS = 9;
export const g = grid(ROWS, COLS);
export const BEDS = 8;
export const BED_WORTH = 10;
export const GRASS_WORTH = 1;

export const GRASS = 0;
export const POND = 1;
export const BED = 2;
export const BRAMBLE = 3;
export const STONE = 4;
/** A flower bed the brambles have taken. */
export const LOST = 5;
/** A bramble seed. `SEED + n` sprouts once n + 1 more stones are laid. */
export const SEED = 6;

const NEAR = g.cells.map((i) => g.neighbors(i));
/** The garden's squares with their neighbors worked out once. */
export const BOARD: FloodBoard = { size: g.size, neighbors: (i) => NEAR[i] };

export const open = (v: number) => v === GRASS || v === BED;
export const thorny = (v: number) => v === BRAMBLE || v === LOST;
export const seeded = (v: number) => v >= SEED;
/** Stones left before a seed sprouts. */
export const waitOf = (v: number) => v - SEED + 1;
export const worth = (v: number) => (v === BED ? BED_WORTH : v === GRASS ? GRASS_WORTH : 0);
const passes = (v: number) => open(v) || seeded(v);

export interface Garden {
  /** What is on each square. */
  cells: number[];
  /** Squares the brambles can still reach, soonest first. Empty once the garden is settled. */
  reach: number[];
  /** Turns until the brambles take each square if left alone, or -1. */
  when: number[];
  /** Squares the brambles take next. */
  next: number[];
  /** Squares the brambles took on the latest turn. */
  grown: number[];
  /** Points for what is left out of the brambles' reach. */
  safe: number;
}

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
function atStake(cells: readonly number[], reach: readonly number[], when: readonly number[]) {
  if (!reach.length || when[reach[reach.length - 1]] < 2) return false;
  return reach.some((i) => cells[i] === GRASS);
}

const take = (cells: number[], i: number) => {
  cells[i] = cells[i] === BED ? LOST : BRAMBLE;
};

/**
 * When the brambles would take each square, counting the wait for seeds to
 * sprout, and the open squares among them, soonest first.
 */
function spread(cells: readonly number[]) {
  const when: number[] = new Array(g.size).fill(-1);
  const reach: number[] = [];
  const waves: number[][] = [[]];
  let safe = 0;
  let seeds = false;
  for (let i = 0; i < g.size; i++) {
    const v = cells[i];
    if (v === GRASS) safe += GRASS_WORTH;
    else if (v === BED) safe += BED_WORTH;
    else if (thorny(v)) {
      when[i] = 0;
      waves[0].push(i);
    } else if (seeded(v)) {
      seeds = true;
      const w = waitOf(v);
      while (waves.length <= w) waves.push([]);
      waves[w].push(i);
    }
  }
  for (let t = 0; t < waves.length; t++) {
    const wave = waves[t];
    if (seeds) for (const i of wave) if (when[i] < 0) when[i] = t;
    for (const i of wave) {
      if (when[i] !== t) continue;
      for (const j of NEAR[i]) {
        if (when[j] >= 0) continue;
        const v = cells[j];
        if (!passes(v)) continue;
        when[j] = t + 1;
        if (waves.length === t + 1) waves.push([]);
        waves[t + 1].push(j);
        if (!seeded(v)) {
          reach.push(j);
          safe -= worth(v);
        }
      }
    }
  }
  return { when, reach, safe };
}

function settle(cells: number[], grown: number[]): Garden {
  const { when, reach, safe } = spread(cells);
  if (atStake(cells, reach, when)) {
    let n = 0;
    while (n < reach.length && when[reach[n]] === 1) n++;
    return { cells, reach, when, next: reach.slice(0, n), grown, safe };
  }
  const from = g.cells.filter((i) => thorny(cells[i]) || seeded(cells[i]));
  const rest = flood(BOARD, from, (i) => passes(cells[i]));
  for (const i of rest.concat(from)) if (passes(cells[i])) take(cells, i);
  return { cells, reach: [], when, next: [], grown: grown.concat(rest), safe };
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
  if (seeded(v)) return "You can't pave a bramble seed";
  if (thorny(v)) return 'The brambles got there first';
  if (now.when[i] < 0) return 'That grass is already safe';
  return '';
}

/** Lays one stone, then lets the brambles spread and seeds sprout. */
export function pave(now: Garden, i: number): Garden {
  const cells = now.cells.slice();
  cells[i] = STONE;
  const grown: number[] = [];
  for (const j of now.next) {
    if (j === i) continue;
    take(cells, j);
    grown.push(j);
  }
  for (let j = 0; j < g.size; j++) {
    if (cells[j] < SEED) continue;
    if (now.when[j] === 1) {
      cells[j] = BRAMBLE;
      grown.push(j);
    } else cells[j]--;
  }
  return settle(cells, grown);
}

export function replay(cells: readonly number[], steps: readonly number[]): Garden {
  let now = begin(cells);
  for (const i of steps) now = pave(now, i);
  return now;
}

// Stored gardens: a character per square (. grass, ~ pond, * flower bed,
// x brambles, and a letter from `a` up for a seed that sprouts after 1, 2, ...
// stones), the target score, and a good line of play as one character per square.
const KINDS = '.~*x';
const SEEDS = 'abcdefghijklmnopqrstuvw';
const CODES =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>?@[]^_{|}~';

export interface Stored {
  cells: number[];
  target: number;
  best: number[];
}

export function write({ cells, target, best }: Stored): string {
  const map = cells.map((v) => (seeded(v) ? SEEDS[v - SEED] : KINDS[v])).join('');
  return `${map} ${target} ${best.map((i) => CODES[i]).join('')}`;
}

export function read(text: string, way = 0): Stored {
  const [map, target, line] = text.split(' ');
  const turned = turnBoard(g.cells, ROWS, COLS, way);
  const to = g.fill(0);
  turned.forEach((from, i) => {
    to[from] = i;
  });
  return {
    cells: turned.map((from) => {
      const wait = SEEDS.indexOf(map[from]);
      return wait < 0 ? KINDS.indexOf(map[from]) : SEED + wait;
    }),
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
  const bed = now.reach.find((i) => now.cells[i] === BED && now.when[i] > 1) ?? -1;
  const near = bed < 0 ? null : routes(BOARD, bed, { open: (i) => passes(now.cells[i]) });
  return bestOf(list, (i) => {
    const gain = pave(now, i).safe - now.safe;
    const guard = near ? -near.steps[i] : 0;
    return gain * 100 + guard - now.when[i] * 0.5;
  })!;
}
