// Generates the paintings of From the Easel: pnpm puzzles from-the-easel [--yes]
import type { CodeGenerator } from 'zolvery/platform';
import { todays } from '../../games/from-the-easel/rules';
import { pack, unpack } from '../../games/from-the-easel/valley';
import { fill } from './bank';
import { makePuzzle } from './from-the-easel-valley';

export const supply = {
  make: ({ day, draw }) => todays(day).map((o) => draw(o.level)),
  solve: (day) =>
    day.flatMap((p, i) => {
      const { x, y } = unpack(p).stand;
      const guess: ['guess', number[]] = ['guess', [x, y]];
      return i ? [['next'], guess] : [guess];
    }),
} satisfies CodeGenerator<string[]>;

await fill('from-the-easel', {
  perFile: 50,
  make(level, random) {
    const p = makePuzzle(level, random);
    return p && pack(p);
  },
  same: (p) => p,
});
