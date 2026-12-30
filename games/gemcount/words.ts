import { puzzleBank } from 'zolvery';
import { decode, dictionary, type Path, type Puzzle, parse, search } from './gems';
import bank from './puzzles.txt';
import list from './words.txt';

export const words = dictionary(list);
// `pnpm puzzles gemcount` generates these.
export const puzzles = puzzleBank(bank);

// The solution read with a puzzle, kept beside it so the view never shows it.
const read = new WeakMap<Puzzle, Path[]>();

export function load(text: string): Puzzle {
  const { puzzle, paths } = parse(words, text);
  const found = paths.length ? paths : search(words, puzzle);
  if (!found) throw new Error('No common words collect every gem. Add a solution');
  puzzle.par = found.length;
  read.set(puzzle, found);
  return puzzle;
}

/** The stored solution for a board, or a searched one. */
export function solve(p: Puzzle): Path[] | null {
  const known = read.get(p);
  if (known) return known;
  const key = `${p.letters} ${p.gems} `;
  const at = bank.startsWith(key) ? 0 : bank.indexOf(`\n${key}`) + 1;
  if (at > 0 || bank.startsWith(key)) {
    return bank
      .slice(at + key.length, bank.indexOf('\n', at))
      .split(' ')
      .map(decode);
  }
  return search(words, p);
}
