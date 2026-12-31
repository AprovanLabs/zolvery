import { type Random, type Strength, wobble } from 'zolvery';
import { type Attempt, MOST_STREAK, type State, shotsLeft, streakBonus } from './contest';
import { COURTS, rangeOf, sureShot, WORTH } from './hoop';

const LEVEL = {
  easy: { aim: 0.16, power: 0.65, skill: -12, whim: 1.2 },
  medium: { aim: 0.12, power: 0.45, skill: -4, whim: 0.8 },
  hard: { aim: 0.08, power: 0.26, skill: 8, whim: 0.5 },
};
/** Share of baskets that are swishes from each spot. */
const CLEAN = [0.45, 0.25, 0.15];

export function choose(s: State, strength: Strength, random: Random): Attempt {
  const L = LEVEL[strength] ?? LEVEL.medium;
  const court = COURTS[s.courts[s.round]];
  const me = s.turn;
  const streak = s.streaks[me];
  const left = shotsLeft(s, me);
  let rival = -1;
  s.scores.forEach((n, i) => {
    if (i !== me) rival = Math.max(rival, n);
  });
  const behind = rival < 0 ? 0 : rival - s.scores[me];

  let spot = 0;
  let top = -Infinity;
  for (let i = 0; i < WORTH.length; i++) {
    const p = Math.max(0.1, Math.min(0.97, (court.odds[i] + L.skill) / 100));
    const now = WORTH[i] + CLEAN[i] + streakBonus(streak);
    // A basket builds the streak for the shots after it.
    const later = Math.min(streak + 1, MOST_STREAK) * 0.12 * Math.min(3, left - 1);
    let value = p * (now + later) + random.next() * L.whim;
    // Far behind late on, only long shots can catch up.
    if (behind > 0 && left <= 4 && behind > left * (WORTH[i] + 1.5)) value -= 1;
    if (value > top) {
      top = value;
      spot = i;
    }
  }
  const sure = sureShot(court, spot);
  const [lo, hi] = rangeOf(court, spot);
  // Miss by a share of the controls' span, as players do.
  const shot = wobble(sure, random, L.aim, (L.power * (hi - lo) * 1000) / sure.power);
  return { x: Math.max(1, shot.x), y: Math.min(-1, shot.y), power: shot.power, spot };
}
