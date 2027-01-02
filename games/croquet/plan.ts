// The size of the lawn and the classic setting, apart from the rules so that
// a summary can sketch a course cheaply.
export const W = 960;
export const H = 600;

export type CourseId = 'short' | 'full' | 'long';

/** A garden course as state keeps it. */
export interface Garden {
  style: string;
  /** Kind, ax, ay, bx, by, r of each obstacle. */
  solids: number[][];
  /** x, y, and way of each hoop, in order. */
  hoops: number[][];
  stake: [number, number];
  /** Shape, ax, ay, bx, by, r, fall x and y and steepness in hundredths. */
  slopes: number[][];
}

/** Hoops on each course and the rounds it may last. A garden allows a few more. */
export const LENGTHS: Record<CourseId, { hoops: number; rounds: number; garden: number }> = {
  short: { hoops: 4, rounds: 10, garden: 12 },
  full: { hoops: 6, rounds: 14, garden: 17 },
  long: { hoops: 12, rounds: 24, garden: 32 },
};

/** Where the classic hoops stand, in the order they are first run. */
export const CLASSIC: [number, number][] = [
  [250, 150],
  [710, 150],
  [710, 450],
  [250, 450],
  [660, 300],
  [300, 300],
];
