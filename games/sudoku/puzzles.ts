import type { Random } from 'zolvery';
import bank from './puzzles.txt';
import { disguise, LEVELS, type Level } from './sudoku';

// The bank holds an equal run of puzzles for each level, easiest first. Each
// was generated for this game and graded by the techniques it needs.
const STRIDE = 82;
export const perLevel = () => Math.floor(bank.length / STRIDE / LEVELS.length);

export const banked = (level: Level, i: number) => {
  const at = (LEVELS.indexOf(level) * perLevel() + i) * STRIDE;
  return bank.slice(at, at + 81);
};

export const draw = (level: Level, random: Random) =>
  disguise(banked(level, random.int(0, perLevel() - 1)), random);
