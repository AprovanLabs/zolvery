import { budget, clampTo, type Random, type Strength, sway } from 'zolvery';
import { count, FULL, gutterAt, roll, SPOTS, type Throw, through, toThrow, up } from './lane';

const LEVEL = {
  easy: { aim: 80, spare: 62, hook: 15, tries: 2, work: 6000 },
  medium: { aim: 46, spare: 40, hook: 50, tries: 5, work: 12000 },
  hard: { aim: 20, spare: 20, hook: 70, tries: 8, work: 20000 },
};

const side = (x: number) => (x < 0 ? -1 : 1);

/** A sensible opening throw at these pins: a hooked ball into the pocket, or straight at what's left. */
export function suggest(rack: number, hook = -60, power = 65): Throw {
  if (rack === FULL) {
    const k = hook > 0 ? -1 : 1;
    return toThrow(hook ? 22 * k : 8, 7 * k, hook, power);
  }
  const pins = SPOTS.filter((_, i) => up(rack, i));
  const front = pins[0];
  // Aim between the front pin and the middle of those it can reach.
  let sum = 0;
  let n = 0;
  for (const p of pins)
    if (Math.abs(p[0] - front[0]) < 35) {
      sum += p[0];
      n++;
    }
  const x = clampTo(front[0] + (sum / n - front[0]) * 0.5, -44, 44);
  const at = clampTo(-x * 0.7, -36, 36);
  return toThrow(at, through(at, x, front[1], 0, power), 0, power);
}

/** Picks a throw for the computer. */
export function choose(rack: number, strength: Strength, random: Random): Throw {
  const L = LEVEL[strength] ?? LEVEL.medium;
  if (rack === FULL) {
    const k = random.next() < 0.8 ? 1 : -1;
    const hook = -k * (L.hook + random.int(-10, 10));
    const power = 62 + sway(random) * L.aim;
    return toThrow(k * 22, k * 7 + clampTo(sway(random) * L.aim, -42, 42), hook, power);
  }
  const pins = SPOTS.filter((_, i) => up(rack, i));
  const left = count(rack);
  const base = suggest(rack);
  let best = base;
  if (left > 1) {
    const work = budget(L.work);
    const plans: Throw[] = [base];
    const front = pins[0];
    const across = -side(front[0]) * 30;
    for (const off of [-6, 6, -11, 11, 0]) {
      for (const at of [across, -across * 0.5]) {
        const x = clampTo(front[0] + off, -48, 48);
        plans.push(toThrow(at, through(at, x, front[1], 0, 65), 0, 65));
      }
    }
    let top = -1;
    for (const p of plans.slice(0, L.tries)) {
      if (work.done) break;
      const g = gutterAt(p);
      if (g >= 0 && g < front[1] + 20) continue;
      // The bot doesn't know how this rack stands, so it tries another.
      const r = roll(rack, p, 7);
      work.spend(r.cost);
      if (r.knocked > top) {
        top = r.knocked;
        best = p;
      }
      if (top === left) break;
    }
  }
  const miss = sway(random) * L.spare;
  return toThrow(best.at / 10, best.to / 10 + miss, best.hook, best.power + sway(random) * 15);
}
