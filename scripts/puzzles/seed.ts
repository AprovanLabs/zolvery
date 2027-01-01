// Chance from any text, for generators that take a seed as a string. Works
// the same in `pnpm puzzles`, in tests, and on the server.
import { createHash } from 'node:crypto';
import { chance, type Random } from 'zolvery/runtime';

/** The same stream of chance for the same text. */
export const seededRandom = (seed: string): Random =>
  chance(createHash('sha256').update(seed).digest('hex'));
