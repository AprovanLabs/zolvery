import { type Seat, type Strength, toPad } from 'zolvery';
import { cellOf, circuit, type State } from './race';

const SKILL = {
  easy: { pace: 0.9, sway: 0.1, greed: 0.86, ease: 0.7 },
  medium: { pace: 0.97, sway: 0.07, greed: 0.93, ease: 0.6 },
  hard: { pace: 1.04, sway: 0.05, greed: 0.98, ease: 0.5 },
};

export function choose(s: State, seat: Seat, strength: Strength) {
  const k = SKILL[strength];
  const car = s.cars[seat];
  if (car.off > 0) return toPad({});
  const c = circuit(s.track);
  const ahead = cellOf(c, car.d + car.v * 0.05);
  // Now and then a driver carries too much speed into a bend.
  if (car.nerve > k.greed) return toPad({ held: car.v < c.safe[ahead] * 1.6 });
  const want = c.safe[ahead] * (k.pace + car.nerve * k.sway);
  return toPad({ held: car.v < want && car.slip < k.ease });
}
