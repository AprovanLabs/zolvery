// Drawings for Least Pleased on a 48 by 48 canvas.
import { Animal, type AnimalMood, type AnimalName, Figure } from 'zolvery';

/** In the order of `ANIMALS`. */
const FACES: AnimalName[] = ['duck', 'turtle', 'bear', 'fox', 'goat', 'rabbit'];
/** In the order of `LANDS`. */
const LAND = ['pond', 'woods', 'hill'];

export function Face({ animal, mood = 'calm' }: { animal: number; mood?: AnimalMood }) {
  return <Animal name={FACES[animal]} mood={mood} />;
}

export function Land({ land }: { land: number }) {
  return <Figure art={LAND[land]} />;
}
