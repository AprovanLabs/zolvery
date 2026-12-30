import { puzzleBank, type Random, type Strength } from 'zolvery';
import { vary } from './binary';
import bank from './puzzles.txt';

// Generated for this game by scripts/puzzles/binary-puzzle.ts.
export const BANK = puzzleBank(bank);

export const make = (level: Strength, random: Random, day: string | null) =>
  vary(BANK.pick(level, random, day), random.int(0, 7), random.int(0, 1) === 1);
