import { type Point, type Random, type Strength, sway } from 'zolvery';
import { EDGE, spotFor } from './board';
import { type State, suggest } from './leg';

const LEVEL = {
  easy: { spread: 110, trebles: false },
  medium: { spread: 75, trebles: true },
  hard: { spread: 48, trebles: true },
};

const fit = (v: number) => Math.max(-EDGE, Math.min(EDGE, Math.round(v))) + 0;

export function choose(s: State, strength: Strength, random: Random): Point {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const [x, y] = spotFor(suggest(s.scores[s.turn], s.double, L.trebles));
  return [fit(x + sway(random) * L.spread), fit(y + sway(random) * L.spread)];
}
