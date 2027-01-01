import { type Random, type Shot, type Strength, sway, toShot } from 'zolvery';
import { aimFor, leanOf, RINGS, W } from './alley';
import { PER_TURN, type State } from './match';

const center = (drop: number) => aimFor(W / 2, drop);
const corner = (i: number) => aimFor(RINGS[i].at[0], RINGS[i].at[1] + 6);
const FIFTY = center(RINGS[2].at[1] + 4);
const FORTY = center(RINGS[3].at[1] + 44);
const THIRTY = center(RINGS[4].at[1] + 100);

/** How unsteady each level's hand is, and how often it goes for a corner. */
const LEVEL = {
  easy: { aim: 0.55, power: 0.6, corner: 0, safe: THIRTY, bold: 0.3 },
  medium: { aim: 0.36, power: 0.42, corner: 0.08, safe: FORTY, bold: 0.3 },
  hard: { aim: 0.17, power: 0.24, corner: 0.12, safe: FORTY, bold: 0.7 },
};

export function choose(s: State, strength: Strength, random: Random): Shot {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const me = s.turn;
  const rival = s.scores.length > 1 ? s.scores[1 - me] : 0;
  const left = s.balls - s.rolls[me].length;
  // Behind near the end, a bolder player chases the corners.
  const chasing = left <= PER_TURN && rival - s.scores[me] > left * 35;
  let target = random.next() < L.bold ? FIFTY : L.safe;
  if (random.next() < (chasing ? L.corner * 2.5 : L.corner)) target = corner(random.int(0, 1));
  return toShot(
    leanOf(target) + sway(random) * L.aim,
    -1,
    target.power / 1000 + sway(random) * L.power,
  );
}
