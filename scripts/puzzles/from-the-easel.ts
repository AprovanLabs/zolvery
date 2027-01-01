// Generates the paintings of From the Easel: pnpm puzzles from-the-easel [--yes]
import { pack } from '../../games/from-the-easel/valley';
import { fill } from './bank';
import { makePuzzle } from './from-the-easel-valley';

await fill('from-the-easel', {
  perFile: 50,
  make(level, random) {
    const p = makePuzzle(level, random);
    return p && pack(p);
  },
  same: (p) => p,
});
