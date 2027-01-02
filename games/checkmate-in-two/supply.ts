// The bank of puzzles, which `pnpm puzzles checkmate-in-two` generates.
import { type ChessMove, chessPosition, puzzleBank, storedAnswers } from 'zolvery';
import bank from './puzzles.txt';
import {
  type Puzzle,
  positionOf,
  readPuzzle,
  SHAPE,
  solves,
  start,
  type View,
  writePuzzle,
} from './rules';

export const puzzles = puzzleBank(bank);
/** Most positions searched for an uploaded puzzle without an answer. */
const NODES = 1500;

/** Finds a solution. Null when there isn't exactly one, or `nodes` run out. */
export function search(p: Puzzle, nodes = NODES): string[] | null {
  const pos = chessPosition(p.fen);
  if (pos.forcing(1, { limit: 1 })!.length) return null;
  const keys = pos.forcing(2, { limit: 2, nodes });
  if (keys?.length !== 1) return null;
  pos.play(keys[0]);
  let best: string[] | null = null;
  let fewest = Infinity;
  for (const reply of pos.moves()) {
    pos.play(reply);
    const mates = pos.mates();
    pos.undo();
    if (mates.length < fewest) {
      fewest = mates.length;
      best = [keys[0].name, reply.name, mates[0].name];
    }
  }
  return best;
}

const answers = storedAnswers<Puzzle, string>(bank, {
  read: readPuzzle,
  write: writePuzzle,
  answer: (text) => text.split(/\s+/),
  solves,
  search: (p) => search(p),
});

export function load(text: unknown) {
  if (typeof text !== 'string' || text.length > 160) throw new Error(SHAPE);
  const p = answers.read(text);
  return start(p, answers.solve(p)!);
}

/** The bot's move: the stored one, or any other when none is found in time. */
export function guess(v: View, pick: (moves: ChessMove[]) => ChessMove): string {
  const known = answers.solve({ fen: v.fen, lead: v.lead });
  if (known) return known[v.played.length];
  const pos = positionOf(v.fen, v.played);
  return pick(pos.moves().filter((m) => !v.missed.includes(m.name))).name;
}
