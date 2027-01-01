// Drawings for Least Pleased on a 48 by 48 canvas.
import { Animal, type AnimalMood, type AnimalName, Figure } from 'zolvery';

/** In the order of `ANIMALS`. */
const FACES: AnimalName[] = ['duck', 'turtle', 'bear', 'fox', 'goat', 'rabbit'];

const ORDERS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];
/** The seat color too close to each animal's own. */
const CLASH = [1, 2, 1, 1, -1, -1];

/** A seat color for each animal's land, chosen so the animal stands out on it. */
export function seatsFor(cast: readonly number[]): number[] {
  const clashes = (o: number[]) => o.filter((seat, k) => CLASH[cast[k]] === seat).length;
  return ORDERS.reduce((a, b) => (clashes(b) < clashes(a) ? b : a));
}

const LAND: string[][] = [
  // Pond
  [
    'bM24 12c11 0 21 5 21 13S35 38 24 38 3 33 3 25s10-13 21-13z',
    'sM11 23c2-2.5 4-2.5 6 0s4 2.5 6 0M24 30c2-2.5 4-2.5 6 0s4 2.5 6 0',
  ],
  // Woods
  ['sM14 33v7M32 33v7', 'bM14 12L5 33h18z', 'bM32 7L21 33h22z'],
  // Hill
  ['bM3 38c5-17 12-25 20-25s13 9 16 14c1-1 2-1 3 0 2 2 3 6 4 11z', 'sM14 28c2-4 4-7 8-8'],
];

export function Face({ animal, mood = 'calm' }: { animal: number; mood?: AnimalMood }) {
  return <Animal name={FACES[animal]} mood={mood} />;
}

export function Land({ land }: { land: number }) {
  return <Figure layers={LAND[land]} color="var(--z-paper)" />;
}
