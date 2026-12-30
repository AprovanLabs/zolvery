import { puzzleBank, type Random, type Strength } from 'zolvery';
import { read, vary } from './dominoes';
import bank from './puzzles.txt';

// Generated for this game by scripts/puzzles/dominosa.ts.
export const BANK = puzzleBank(bank);

export function make(level: Strength, random: Random, day: string | null) {
  const text = BANK.pick(level, random, day);
  const order = Array.from({ length: read(text).top + 1 }, (_, i) => i);
  return vary(text, random.int(0, 3), random.shuffle(order));
}
