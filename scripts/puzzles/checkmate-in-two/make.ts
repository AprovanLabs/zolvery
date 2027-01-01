// Makes Checkmate in Two puzzles from a seed and a difficulty. Positions come
// from real games in the Lichess puzzle database (CC0), graded by its ratings.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type ChessMove, chessPosition, type Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import {
  type Puzzle,
  readPuzzle,
  solves,
  writePuzzle,
} from '../../../games/checkmate-in-two/rules';

export const SOURCE = 'scripts/puzzles/checkmate-in-two/positions.txt';

/** Ratings each level draws from. */
export const RATINGS: Record<Strength, [number, number]> = {
  easy: [800, 1150],
  medium: [1300, 1650],
  hard: [1850, 2500],
};

export interface Candidate {
  rating: number;
  puzzle: Puzzle;
  line: string[];
}

/** One line of the source list: `<rating> <puzzle>=<line>`. */
export function readCandidate(text: string): Candidate {
  const cut = text.indexOf(' ');
  const [puzzle, line] = text.slice(cut + 1).split('=');
  return { rating: Number(text.slice(0, cut)), puzzle: readPuzzle(puzzle), line: line.split(' ') };
}

export const writeCandidate = (c: Candidate) => `${c.rating} ${write(c)}`;
const write = (c: Candidate) => `${writePuzzle(c.puzzle)}=${c.line.join(' ')}`;

let source: Candidate[] | null = null;
export function candidates(): Candidate[] {
  source ??= readFileSync(SOURCE, 'utf8')
    .split('\n')
    .filter((l) => l && !l.startsWith('#'))
    .map(readCandidate);
  return source;
}

/** The same text for a position and its mirror image. */
export function same(text: string): string {
  const [rows, side] = text.split(' ');
  const flat = rows.replace(/\d/g, (d) => '.'.repeat(Number(d)));
  const mirror = flat
    .split('/')
    .map((r) => [...r].reverse().join(''))
    .join('/');
  return `${[flat, mirror].sort()[0]} ${side}`;
}

const plain = (m: ChessMove) => !m.promote || m.promote === 'queen';

/**
 * Whether a candidate makes a fair puzzle: no mate in one, exactly one first
 * move that forces mate in two, and enough other moves to choose from.
 */
export function fair({ puzzle, line }: Candidate): boolean {
  if (!solves(puzzle, line)) return false;
  const pos = chessPosition(puzzle.fen);
  if (pos.moves().filter(plain).length < 12) return false;
  if (pos.mates().length) return false;
  const keys = pos.forcing(2, { limit: 2, nodes: 400_000 });
  return keys?.length === 1 && keys[0].name === line[0];
}

/** A puzzle for this seed and difficulty, in the form the game reads. */
export function generate(
  seed: string,
  difficulty: Strength,
  from: readonly Candidate[] = candidates(),
): string {
  const [low, high] = RATINGS[difficulty];
  const pool = from.filter((c) => c.rating >= low && c.rating <= high);
  if (!pool.length) throw new Error(`No ${difficulty} positions`);
  const random = chance(createHash('sha256').update(`${difficulty}:${seed}`).digest('hex'));
  const at = random.int(0, pool.length - 1);
  for (let i = 0; i < pool.length; i++) {
    const c = pool[(at + i) % pool.length];
    if (fair(c)) return write(c);
  }
  throw new Error(`No fair ${difficulty} position`);
}
