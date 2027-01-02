// Fills the bank of Hide the Thorns, and makes more sheets for the server on request.
import { turnBoard } from 'zolvery';
import { readPaper } from '../../games/hide-the-thorns/paper';
import { fill } from './bank';
import { generate } from './hide-the-thorns/make';

export const supply = {};

await fill('hide-the-thorns', {
  counts: { easy: 200, medium: 400, hard: 150 },
  make: (level, r) => generate(r, level),
  same(text) {
    const p = readPaper(text.split('=')[0]);
    return [0, 1, 2, 3, 4, 5, 6, 7]
      .map((w) => `${p.cols}:${turnBoard(p.marks, p.rows, p.cols, w).join('')}`)
      .sort()[0];
  },
});
