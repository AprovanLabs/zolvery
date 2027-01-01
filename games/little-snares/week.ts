// Weekly piece sets, the puzzles made from them, and their names.
import { dayNumber, type Entry, weekNumber } from 'zolvery';
import { kitScene, sceneOf } from './art';
import {
  countOf,
  EXTRAS,
  kitOf,
  LEAST,
  PIECES,
  readField,
  replay,
  sameAs,
  shapeProblem,
  solve,
  solvedAt,
  unpackWay,
} from './snare';
import bank from './weeks.json';

/** One week's set. Each puzzle is a board and its solution, split by a space. */
export type Week = { name: string; extras: string; puzzles: string[] };

/** What a dealt puzzle keeps hidden. */
export type Secret = { board: string; way: string; name: number };

// `pnpm puzzles little-snares` generates these.
const WEEKS: Week[] = bank;
/** The week that opens the rotation. */
const FIRST = weekNumber('2026-12-28');

export const WEEK_COUNT = WEEKS.length;
export const weekAt = (n: number): Week =>
  WEEKS[((n % WEEKS.length) + WEEKS.length) % WEEKS.length];
export const weekOf = (day: string): Week => weekAt(weekNumber(day) - FIRST);

export const split = (p: string): [board: string, way: string] => {
  const [board, way] = p.split(' ');
  return [board, way];
};

/** Every example of a week. The last puzzle is kept for the computer player. */
export const examplesOf = (w: Week) => w.puzzles.slice(0, -1).map(split);

const TIERS = ['warm-up', 'middle', 'hard'];

/**
 * The examples to deal on one day, as indexes into `examplesOf`. Examples come
 * easiest first in three equal runs, and each day of the week takes the next
 * of every run, so daily visitors meet new puzzles.
 */
export function todaysExamples(w: Week, day: string): { at: number; tier: string }[] {
  const n = w.puzzles.length - 1;
  const d = (((dayNumber(day) + 3) % 7) + 7) % 7;
  const out: { at: number; tier: string }[] = [];
  TIERS.forEach((tier, t) => {
    const from = Math.floor((t * n) / TIERS.length);
    const run = Math.floor(((t + 1) * n) / TIERS.length) - from;
    if (run > 0) out.push({ at: from + (d % run), tier });
  });
  return out;
}
export const spareOf = (w: Week) => split(w.puzzles[w.puzzles.length - 1]);

export const kitFor = (extras: string) => kitOf(extras.split(''));

/** The solution in the bank for a board, if it is there. */
export function knownWay(board: string): string | null {
  for (const w of WEEKS)
    for (const p of w.puzzles) if (p.startsWith(board)) return p.slice(board.length + 1);
  return null;
}

/** Whether `way` catches every imp on `board`. */
export function solves(board: unknown, way: unknown): boolean {
  if (shapeProblem(board)) return false;
  const moves = unpackWay(way);
  if (!moves || moves.length < LEAST) return false;
  const f = readField(board as string);
  const end = replay(f, moves);
  return !!end && solvedAt(f, end);
}

export function readWeek(c: any): Week {
  const ok =
    c &&
    typeof c.name === 'string' &&
    c.name.length > 0 &&
    c.name.length <= 40 &&
    typeof c.extras === 'string' &&
    c.extras.length <= 2 &&
    [...c.extras].every((e) => EXTRAS.includes(e)) &&
    Array.isArray(c.puzzles) &&
    c.puzzles.length >= 2 &&
    c.puzzles.length <= 22 &&
    c.puzzles.every((p: unknown) => typeof p === 'string' && solves(...split(p)));
  if (!ok) throw new Error('A week needs a name, up to two extra pieces, and solved puzzles');
  return { name: c.name, extras: c.extras, puzzles: c.puzzles.slice() };
}

/** Why a builder can't enter this board and solution, or ''. */
export function entryProblem(
  board: unknown,
  way: unknown,
  extras: string,
  taken: readonly string[],
): string {
  const why = shapeProblem(board, kitFor(extras));
  if (why) return why;
  const b = board as string;
  if (isCopy(b, taken)) return COPY;
  const moves = unpackWay(way);
  if (!moves) return 'Solve your puzzle in 12 moves or fewer.';
  const f = readField(b);
  const end = replay(f, moves);
  if (!end || !solvedAt(f, end)) return 'Solve your puzzle first.';
  if (moves.length < LEAST || solve(f, f.start, LEAST - 1, 400).way)
    return `Too easy. Make it take at least ${LEAST} moves.`;
  return '';
}

export const COPY = 'That puzzle is already here. Make one of your own.';
export function isCopy(board: string, taken: readonly string[]): boolean {
  const key = sameAs(board);
  return taken.some((t) => t === board || sameAs(t) === key);
}

// Names come from fixed lists, so nobody has to screen them.

const FIRSTS = [
  'Crooked',
  'Moonlit',
  'Sneaky',
  'Tangled',
  'Sleepy',
  'Winding',
  'Hushed',
  'Twisty',
  'Foggy',
  'Sly',
  'Wandering',
  'Hidden',
  'Dusky',
  'Restless',
  'Cunning',
  'Lantern',
];
const LASTS: Record<string, string[]> = {
  S: ['Peekaboo', 'Retreat', 'Blush', 'Fright'],
  m: ['Bog', 'Wallow', 'Mire', 'Puddle'],
  '~': ['Ford', 'Shore', 'Millpond', 'Ferry'],
  u: ['Warren', 'Shortcut', 'Hollow', 'Tunnel'],
  b: ['Bramble', 'Picnic', 'Orchard', 'Snack'],
  a: ['Cloister', 'Gateway', 'Arcade', 'Bridge'],
  '': ['Glade', 'Chase', 'Snare', 'Thicket', 'Meadow', 'Detour'],
};

function hash(text: string): number {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 1000003;
  return h;
}

export const NAMES = 64;

/** One of several names that suit a board. */
export function titleOf(board: string, n = 0): string {
  const lasts: string[] = [];
  for (const e of EXTRAS) if (board.includes(e)) lasts.push(...LASTS[e]);
  if (!lasts.length) lasts.push(...LASTS['']);
  const h = hash(board);
  const k = (h + n * 5) % FIRSTS.length;
  return `${FIRSTS[k]} ${lasts[(Math.floor(h / 16) + n) % lasts.length]}`;
}

/** A name for each puzzle of a week, none used twice. */
export function namesOf(w: Week): number[] {
  const used: string[] = [];
  return w.puzzles.map((p) => {
    const [b] = split(p);
    let n = 0;
    while (n < NAMES - 1 && used.includes(titleOf(b, n))) n++;
    used.push(titleOf(b, n));
    return n;
  });
}

export const isName = (n: unknown): n is number =>
  Number.isInteger(n) && (n as number) >= 0 && (n as number) < NAMES;

export const moves = (n: number) => `${n} ${n === 1 ? 'move' : 'moves'}`;

export const extrasIn = (board: string) => EXTRAS.filter((e) => board.includes(e));

export const goalOf = (board: string, n: number) =>
  `Catch ${countOf(board, 'I') + countOf(board, 'S') === 1 ? 'the imp' : 'both imps'} in ${moves(n)}.`;

export function entryOf({ board, way, name }: Secret): Entry {
  const title = titleOf(board, name);
  const goal = goalOf(board, way.length);
  const tags = extrasIn(board).map((e) => PIECES[e].name);
  return {
    title,
    caption: goal,
    ...(tags.length ? { tags } : {}),
    scene: sceneOf(board, `A puzzle board. ${goal}`),
  };
}

const SUPPLY: Record<string, string> = {
  S: 'shy imps',
  m: 'mud',
  '~': 'ponds',
  u: 'a burrow',
  b: 'berries',
  a: 'arches',
};

export function supplyOf(extras: string): string {
  const names = extras
    .split('')
    .filter(Boolean)
    .map((e) => SUPPLY[e]);
  return names.length
    ? `This week’s builders get the usual imps, snares, and rocks, plus ${names.join(' and ')}.`
    : 'This week’s builders get imps, snares, and rocks.';
}

export function promptOf(w: Week): Entry {
  return {
    title: w.name,
    text: supplyOf(w.extras),
    scene: kitScene(w.extras.split('').filter(Boolean), `Pieces for ${w.name}`),
  };
}
