import { puzzleBank } from 'zolvery';
import { dictionary, type Puzzle, parse, route } from './ladder';
import bank from './puzzles.txt';
import list from './words.txt';

export const words = dictionary(list);
// `pnpm puzzles word-ladder` generates these.
export const puzzles = puzzleBank(bank);

// The ladder read for a puzzle, kept beside it so the view never shows it.
const read = new WeakMap<Puzzle, string[]>();

export function load(text: string): Puzzle {
  const l = parse(words, text);
  const p = { from: l[0], to: l[l.length - 1], par: l.length - 1 };
  read.set(p, l.slice(1));
  return p;
}

/** The stored ladder between two words, or a searched one. */
export function solve(p: Puzzle): string[] | null {
  const known = read.get(p);
  if (known) return known;
  const all = `\n${bank}`;
  for (let at = all.indexOf(`\n${p.from} `); at >= 0; at = all.indexOf(`\n${p.from} `, at + 1)) {
    const l = all.slice(at + 1, all.indexOf('\n', at + 1)).split(' ');
    if (l[l.length - 1] === p.to) return l.slice(1);
  }
  return route(words, p.from, p.to);
}
