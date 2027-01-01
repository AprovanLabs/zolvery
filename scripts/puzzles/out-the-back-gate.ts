// Generates yards for Out the Back Gate.
import { fill } from './bank';
import { make, same } from './out-the-back-gate/make';

export const supply = {};

await fill('out-the-back-gate', {
  maker: make,
  same,
  counts: { easy: 150, medium: 400, hard: 150 },
});
