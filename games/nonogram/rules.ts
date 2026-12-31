import { puzzleBank, sheetPuzzle } from 'zolvery';
import { CROSS, next, type Picture, read, SHADE, solve, unpack } from './picture';
import bank from './puzzles.txt';

// `pnpm puzzles nonogram` packs these.
const puzzles = puzzleBank(bank);

/** A fill-in puzzle that names its picture only once it is solved. */
export function nonogram() {
  const base = sheetPuzzle<Picture>({
    name: 'Nonogram',
    description:
      'Shade squares to match the numbers beside each row and column, and reveal a picture.',
    make: (level, random, day) => unpack(puzzles.pick(level, random, day)),
    read,
    distinct: puzzles.count('medium'),
    solve,
    most: SHADE,
    blank: CROSS,
    next,
  });
  return {
    ...base,
    view: (s: Parameters<typeof base.view>[0]) => {
      const seen = base.view(s);
      return base.end!(s) ? seen : { ...seen, title: '' };
    },
  };
}
