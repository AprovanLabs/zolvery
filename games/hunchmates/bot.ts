import { type Point, type Random, type Strength, sway } from 'zolvery';
import { SIZE } from './landscape';
import { placesOf, type Round } from './rules';

/** How often a computer player takes each of a prompt's places, best first. */
const LEAN: Record<Strength, number[]> = {
  easy: [6, 3, 1.5],
  medium: [8, 2, 0.6],
  hard: [9, 1, 0.3],
};
const WOBBLE: Record<Strength, number> = { easy: 60, medium: 40, hard: 25 };

const clamp = (v: number) => Math.max(0, Math.min(SIZE, Math.round(v)));

/** Pins near one of the places the prompt suggests. */
export function hunch(round: Round, strength: Strength, random: Random): Point {
  const n = Math.min(placesOf(round.prompt).length, round.map.spots.length);
  const lean = LEAN[strength].slice(0, n);
  let roll = random.next() * lean.reduce((a, b) => a + b, 0);
  let i = 0;
  while (i < n - 1 && roll >= lean[i]) roll -= lean[i++];
  const [x, y] = round.map.spots[i].at;
  const w = WOBBLE[strength];
  return [clamp(x + sway(random) * w), clamp(y + sway(random) * w)];
}
