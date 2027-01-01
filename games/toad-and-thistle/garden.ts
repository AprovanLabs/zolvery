// A 4 by 4 garden. Each turn offers three pairs of ground and creature.
import { dayNumber, grid, type PuzzleBank, type Random, type Strength, turnBoard } from 'zolvery';

export const N = 4;
export const g = grid(N);
export const TURNS = 12;
export const OFFERS = 3;
export const NONE = -1;

export const POND = 0;
export const THISTLE = 1;
export const CLOVER = 2;
export const TOAD = 0;
export const BEE = 1;
export const SNAIL = 2;

export const GROUNDS = ['Pond', 'Thistle', 'Clover'];
export const CREATURES = ['Toad', 'Bee', 'Snail'];
/** Soft ground for pond, thistle, and clover. */
export const TINTS = ['#cfe2ff', '#e6d9ff', '#d3efcf'] as const;
/** Each creature lives on the ground of the same number. */
export const suits = (creature: number, ground: number) => ground === creature;

/** A pair is one number: ground times 3 plus creature. */
export const groundOf = (pair: number) => Math.floor(pair / 3);
export const creatureOf = (pair: number) => pair % 3;

export const NEAR: number[][] = g.cells.map((i) => g.neighbors(i));
/** Other squares in the same row or column. */
export const LINES: number[][] = g.cells.map((i) =>
  g.cells.filter((j) => j !== i && (g.row(j) === g.row(i) || g.col(j) === g.col(i))),
);

/** What each happy creature scores. */
export const HAPPY = 5;
/** A patch scores 2 a square once it has three. */
export const patchWorth = (n: number) => (n >= 3 ? n * 2 : 0);

export interface Garden {
  ground: number[];
  life: number[];
}

/** [offer, square for the ground, square for the creature or -1] */
export type Turn = [pick: number, lay: number, put: number];

const seen = new Uint8Array(16);
const stack = new Int8Array(16);

/** Size of the group of equal values holding `i`. Leaves its squares marked in `seen`. */
function spread(a: ArrayLike<number>, i: number): number {
  const v = a[i];
  seen.fill(0);
  seen[i] = 1;
  let top = 0;
  let n = 0;
  stack[0] = i;
  while (top >= 0) {
    const x = stack[top--];
    n++;
    const near = NEAR[x];
    for (let k = 0; k < near.length; k++) {
      const y = near[k];
      if (!seen[y] && a[y] === v) {
        seen[y] = 1;
        stack[++top] = y;
      }
    }
  }
  return n;
}

/** The largest patch of each ground. */
export function patches(ground: ArrayLike<number>): number[] {
  const most = [0, 0, 0];
  let done = 0;
  for (let i = 0; i < 16; i++) {
    const v = ground[i];
    if (v < 0 || done & (1 << i)) continue;
    const n = spread(ground, i);
    for (let j = i; j < 16; j++) if (seen[j]) done |= 1 << j;
    if (n > most[v]) most[v] = n;
  }
  return most;
}

/** The squares of the largest patch of `kind`. */
export function largestPatch(ground: readonly number[], kind: number): number[] {
  let best: number[] = [];
  const done = new Set<number>();
  for (const i of g.cells) {
    if (ground[i] !== kind || done.has(i)) continue;
    spread(ground, i);
    const cells = g.cells.filter((j) => seen[j]);
    for (const j of cells) done.add(j);
    if (cells.length > best.length) best = cells;
  }
  return best;
}

/** How many kinds of ground meet at `i`, counting its own. */
export function meeting(ground: ArrayLike<number>, i: number): number {
  let m = 1 << ground[i];
  const near = NEAR[i];
  for (let k = 0; k < near.length; k++) if (ground[near[k]] >= 0) m |= 1 << ground[near[k]];
  return (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);
}

/** Bees in the row and in the column of `i`, itself included. */
export function inLines(life: ArrayLike<number>, i: number): [number, number] {
  let row = 1;
  let col = 1;
  const line = LINES[i];
  for (let k = 0; k < line.length; k++) {
    const j = line[k];
    if (life[j] !== life[i]) continue;
    if (j >> 2 === i >> 2) row++;
    else col++;
  }
  return [row, col];
}

export const groupAt = (life: ArrayLike<number>, i: number) => spread(life, i);

/** How far the creature on `i` is toward the three it wants. */
export function progress(ground: ArrayLike<number>, life: ArrayLike<number>, i: number): number {
  const c = life[i];
  if (c === TOAD) return meeting(ground, i);
  if (c === BEE) {
    const [row, col] = inLines(life, i);
    return Math.min(3, Math.max(row, col));
  }
  if (c === SNAIL) return Math.min(3, spread(life, i));
  return 0;
}

/** What the creature on `i` scores. */
export function worth(ground: ArrayLike<number>, life: ArrayLike<number>, i: number): number {
  return progress(ground, life, i) >= 3 ? HAPPY : 0;
}

export interface Tally {
  ground: number[];
  life: number[];
  total: number;
}

export function tally({ ground, life }: Garden): Tally {
  const gs = patches(ground).map(patchWorth);
  const ls = [0, 0, 0];
  for (let i = 0; i < 16; i++) if (life[i] >= 0) ls[life[i]] += worth(ground, life, i);
  return { ground: gs, life: ls, total: gs[0] + gs[1] + gs[2] + ls[0] + ls[1] + ls[2] };
}

export const offersAt = (deck: readonly number[], turn: number) =>
  deck.slice(turn * OFFERS, turn * OFFERS + OFFERS);

/** Free squares where `creature` may settle. */
export const homes = ({ ground, life }: Garden, creature: number): number[] =>
  g.cells.filter((i) => life[i] < 0 && suits(creature, ground[i]));

export function after({ ground, life }: Garden, pair: number, lay: number, put: number): Garden {
  const next = { ground: ground.slice(), life: life.slice() };
  next.ground[lay] = groundOf(pair);
  if (put >= 0) next.life[put] = creatureOf(pair);
  return next;
}

export function replay(start: readonly number[], deck: readonly number[], turns: Turn[]): Garden {
  let now: Garden = { ground: start.slice(), life: g.fill(NONE) };
  turns.forEach(([pick, lay, put], t) => {
    now = after(now, deck[t * OFFERS + pick], lay, put);
  });
  return now;
}

/** Why a turn can't be played, or ''. */
export function problem(now: Garden, offers: readonly number[], turn: unknown): string {
  if (!Array.isArray(turn) || turn.length !== 3) return 'Choose a pair';
  const [pick, lay, put] = turn;
  if (!Number.isInteger(pick) || pick < 0 || pick >= offers.length) return 'Choose a pair';
  if (!g.isCell(lay)) return 'Choose a square for the ground';
  if (now.ground[lay] >= 0) return 'That square already has ground';
  const laid = after(now, offers[pick], lay, NONE);
  const open = homes(laid, creatureOf(offers[pick]));
  if (put === NONE) return open.length ? 'Choose a home for the creature' : '';
  if (!g.isCell(put) || !open.includes(put)) return "That creature can't live there";
  return '';
}

// Stored deals: 16 squares (`.` or a ground digit), 36 pairs, and par.

export interface Deal {
  start: number[];
  deck: number[];
  par: number;
}

export const writeDeal = (d: Deal) =>
  `${d.start.map((v) => (v < 0 ? '.' : v)).join('')} ${d.deck.join('')} ${d.par}`;

export function readDeal(text: string, way = 0): Deal {
  if (typeof text !== 'string' || !/^[.0-2]{16} [0-8]{36} \d{1,3}$/.test(text))
    throw new Error('A deal is 16 squares, 36 pairs, and a target');
  const [cells, deck, par] = text.split(' ');
  const start = [...cells].map((c) => (c === '.' ? NONE : Number(c)));
  if (start.filter((v) => v < 0).length !== TURNS)
    throw new Error(`A deal leaves ${TURNS} squares free`);
  return { start: turnBoard(start, N, N, way), deck: [...deck].map(Number), par: Number(par) };
}

const LEVELS: Strength[] = ['easy', 'medium', 'medium', 'hard'];

export const dealCount = (bank: PuzzleBank) =>
  bank.count('easy') + bank.count('medium') + bank.count('hard');

/** Walks through every stored deal, mixing the levels. */
export function dealAt(bank: PuzzleBank, n: number): string {
  const level = LEVELS[n % 4];
  const k = Math.floor(n / 4);
  const i = level === 'medium' ? k * 2 + (n % 4) - 1 : k;
  return bank.get(level, i % bank.count(level));
}

export function dealFor(bank: PuzzleBank, random: Random, day: string | null): string {
  const total = dealCount(bank);
  return dealAt(bank, day ? ((dayNumber(day) % total) + total) % total : random.int(0, total - 1));
}
