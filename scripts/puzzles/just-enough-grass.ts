// Generates fields for Just Enough Grass.
import { board } from '../../games/just-enough-grass/field';
import { fill } from './bank';
import { make } from './just-enough-grass/make';

// Lets moderators ask the server for more fields.
export const supply = {};

await fill('just-enough-grass', {
  maker: make,
  same: board.same,
  counts: { easy: 150, medium: 400, hard: 100 },
});
