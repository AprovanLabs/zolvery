import {
  onlySolution,
  puzzleBank,
  type SheetFill,
  sheetPuzzle,
  turnBoard,
  turnOfDay,
} from 'zolvery';
import { type Garden, MOST, next, read, search, spell, unpack, write } from './plots';
import bank from './puzzles.txt';

// `pnpm puzzles garden-plots` generates these.
const puzzles = puzzleBank(bank);

/** A fill-in puzzle whose hints plant a whole plot. */
export function gardenPlots() {
  const base = sheetPuzzle<Garden>({
    name: 'Garden Plots',
    description: 'Divide the field into rectangles, each holding one number that gives its size.',
    make(level, random, day) {
      const g = unpack(puzzles.pick(level, random, day));
      return spell({
        size: g.size,
        clues: turnBoard(g.clues, g.size, g.size, turnOfDay(random, day)),
      });
    },
    read,
    distinct: 400,
    solve: (g) => onlySolution(search(g)),
    most: MOST,
    write,
  });
  return {
    ...base,
    moves: {
      ...base.moves,
      hint(s: Parameters<typeof base.moves.hint>[0]) {
        const i = next(s);
        const v = s.solution[i];
        const fills: SheetFill[] = [];
        for (let j = 0; j < s.cells.length; j++) {
          if (s.solution[j] === v) fills.push([j, v]);
          else if (s.cells[j] === v) fills.push([j, 0]);
        }
        base.moves.fill(s, fills);
        s.hints++;
      },
    },
  };
}
