// Fills the bank of Maze Solitaire deals. `generateDeal` makes and proves each one.
import { generateDeal } from '../../games/maze-solitaire/make';
import { fill } from './bank';

export const supply = {};

await fill('maze-solitaire', {
  make: generateDeal,
  same: (p) => p.split('=')[0],
  counts: { easy: 150, medium: 400, hard: 150 },
});
