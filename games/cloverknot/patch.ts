// The board and scoring of Cloverknot, apart from its word list.
import { type CrossPlay, crossword, type Seat } from 'zolvery';

export const patch = crossword([
  '#.........#',
  '...........',
  '...........',
  '...........',
  '...........',
  '...........',
  '...........',
  '...........',
  '...........',
  '...........',
  '...........',
  '#.........#',
]);

/** How many of each letter a bag holds. */
export const MIX: Record<string, number> = {
  a: 11,
  b: 3,
  c: 5,
  d: 5,
  e: 14,
  f: 3,
  g: 4,
  h: 4,
  i: 10,
  k: 2,
  l: 7,
  m: 4,
  n: 8,
  o: 9,
  p: 4,
  r: 9,
  s: 8,
  t: 9,
  u: 5,
  v: 1,
  w: 2,
  y: 3,
};
export const LETTERS = Object.keys(MIX).join('');

export const RACK = 8;
export const SHORTEST = 3;
export const LONGEST = 7;
/** Points for a word, by length. */
export const POINTS = [0, 0, 0, 3, 5, 8, 12, 17];
export const CLOVER = 5;
export const CLOVERS = 14;
/** Turns each player gets, by the number of players. */
export const EACH = [0, 0, 8, 6, 5];

export interface Last {
  seat: Seat;
  /** The main word made, or '' for a swap. */
  word: string;
  /** How many words were made. */
  made: number;
  cells: number[];
  points: number;
  clovers: number;
}

export interface View {
  board: string;
  /** Cells that hold a clover, covered or not. */
  clovers: number[];
  /** This player's letters. Empty for spectators. */
  rack: string;
  scores: number[];
  /** Clovers each seat has picked. */
  picked: number[];
  each: number;
  turns: number;
  last: Last | null;
}

export const wordPoints = (word: string) => POINTS[word.length] ?? 0;
export const cloversIn = (p: CrossPlay, clovers: readonly number[]) =>
  p.tiles.filter(([i]) => clovers.includes(i)).length;
export const pointsFor = (p: CrossPlay, clovers: readonly number[]) =>
  p.words.reduce((t, w) => t + wordPoints(w.word), 0) + CLOVER * cloversIn(p, clovers);

type Clock = Pick<View, 'scores' | 'each' | 'turns'>;
export const turnOf = (s: Clock): Seat => s.turns % s.scores.length;
export const over = (s: Clock) => s.turns >= s.each * s.scores.length;
/** The round being played, from 1. */
export const roundOf = (s: Clock) => Math.min(s.each, Math.floor(s.turns / s.scores.length) + 1);
