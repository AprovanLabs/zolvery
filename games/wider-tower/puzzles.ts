import { dayNumber, type Random } from 'zolvery';
import bank from './puzzles.txt';
import type { Pegs } from './tower';

// Each line holds three pegs split by '/', the goal peg, and a shortest
// solution, padded with dots. Every puzzle was generated for this game.
const STRIDE = 25;
export const LEVELS = ['easy', 'medium', 'hard'] as const;
export type Level = (typeof LEVELS)[number];
export const RUNS: Record<Level, [first: number, count: number]> = {
  easy: [0, 140],
  medium: [140, 400],
  hard: [540, 140],
};

const digits = (s: string) => Array.from(s.replace(/\.+$/, ''), Number);

export function banked(i: number): { start: Pegs; goal: number; known: number[] } {
  const line = bank.slice(i * STRIDE, i * STRIDE + STRIDE - 1);
  return {
    start: line.slice(0, 7).replace(/\.+$/, '').split('/').map(digits),
    goal: Number(line[7]),
    known: digits(line.slice(8)),
  };
}

export function draw(level: Level, random: Random) {
  const [first, count] = RUNS[level] ?? RUNS.medium;
  return banked(first + random.int(0, count - 1));
}

/** Each day takes the next medium puzzle, so none repeats for 400 days. */
export function forDay(day: string) {
  const [first, count] = RUNS.medium;
  return banked(first + (((dayNumber(day) % count) + count) % count));
}
