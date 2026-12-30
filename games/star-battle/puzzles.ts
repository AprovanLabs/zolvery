import { puzzleBank, type Random, type Strength } from 'zolvery';
import bank from './puzzles.txt';
import { vary } from './stars';

// Generated for this game by scripts/puzzles/star-battle.ts.
export const BANK = puzzleBank(bank);

export const make = (level: Strength, random: Random, day: string | null) =>
  vary(BANK.pick(level, random, day), random.int(0, 7));
