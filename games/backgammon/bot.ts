import { bestOf, budget, diceThrows, type Random, type Strength, withDoubles } from 'zolvery';
import { BAR, CHECKERS, OFF, type Turn, turnsFor } from './board';

// How many of the 36 throws hit a lone checker `d` points away.
const SHOTS = [0, 11, 12, 14, 15, 15, 17, 6, 6, 5, 3, 2, 3, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 0, 1];

// What holding each point is worth in contact.
const POINT = [
  0, 1, 1.5, 2.5, 4, 6, 5, 5.5, 4, 3, 2.5, 2, 1.5, 2, 1, 1, 1, 1, 2, 2.5, 4, 4, 3, 2.5, 2,
];

/** The same position from the other side. */
export function flip(pos: number[], theirOff: number): number[] {
  const out = Array<number>(26).fill(0);
  out[OFF] = theirOff;
  let seen = theirOff;
  for (let i = 1; i <= 24; i++) {
    out[25 - i] = -pos[i];
    if (pos[i] < 0) seen -= pos[i];
  }
  out[BAR] = CHECKERS - seen;
  return out;
}

/** How good `pos` is for the side that just moved. */
export function evaluate(pos: number[], theirOff: number): number {
  if (pos[OFF] === CHECKERS) return 10000;
  let mine = 0;
  let theirs = 0;
  let theirBar = CHECKERS - theirOff;
  let rear = 0;
  let theirRear = 26;
  for (let i = 1; i <= BAR; i++) {
    const v = pos[i];
    if (v > 0) {
      mine += i * v;
      rear = i;
    } else if (v < 0) {
      theirs += (25 - i) * -v;
      theirBar += v;
      if (i < theirRear) theirRear = i;
    }
  }
  theirs += BAR * theirBar;
  if (theirBar > 0) theirRear = 0;
  let score = theirs - mine;

  if (rear < theirRear) {
    // A pure race: avoid wasted pips deep in the home board.
    for (let i = 1; i <= 3; i++) if (pos[i] > 2) score -= (pos[i] - 2) * (4 - i) * 0.4;
    return score + pos[OFF] * 0.5;
  }

  let run = 0;
  let home = 0;
  let theirHome = 0;
  for (let i = 1; i <= 24; i++) {
    const v = pos[i];
    if (v >= 2) {
      score += POINT[i];
      run++;
      if (run > 2) score += (run - 2) * 2.5;
      if (i <= 6) home++;
      if (v > 4) score -= (v - 4) * (i <= 3 ? 3 : 1.5);
    } else {
      run = 0;
      if (v <= -2 && i >= 19) theirHome++;
    }
  }

  const cost = 8 + theirHome * 3;
  for (let i = 1; i <= 24; i++) {
    if (pos[i] !== 1 || i < theirRear) continue;
    let safe = 1;
    for (let d = 1; d <= 12 && d <= i; d++) {
      const at = i - d;
      if (at === 0 ? theirBar > 0 : pos[at] < 0) safe *= 1 - SHOTS[d] / 36;
    }
    score -= (1 - safe) * (cost + (25 - i) * 0.9);
  }
  score += theirBar * (6 + home * 3);
  return score;
}

const THROWS = diceThrows().map(({ value, p }) => ({ dice: withDoubles(value), p }));

/** The opponent's best reply to `pos`, averaged over every throw. */
function reply(pos: number[], theirOff: number, spend: (n: number) => boolean): number | null {
  const other = flip(pos, theirOff);
  let sum = 0;
  for (const { dice, p } of THROWS) {
    const all = turnsFor(other, dice, 40);
    if (!spend(all.length + 1)) return null;
    let best = all.length ? -Infinity : evaluate(other, pos[OFF]);
    for (const t of all) best = Math.max(best, evaluate(t.pos, pos[OFF]));
    sum -= best * p;
  }
  return sum;
}

/** Positions the hard bot may weigh when looking at replies. */
const LOOKAHEAD = 300;

export function choose(
  pos: number[],
  theirOff: number,
  dice: number[],
  strength: Strength,
  random: Random,
): Turn {
  const all = turnsFor(pos, withDoubles(dice));
  if (all.length === 1) return all[0];
  if (strength !== 'hard') {
    const noise = strength === 'easy' ? 40 : 6;
    return bestOf(all, (t) => evaluate(t.pos, theirOff) + random.next() * noise)!;
  }
  const ranked = all.map((t) => ({ t, v: evaluate(t.pos, theirOff) })).sort((a, b) => b.v - a.v);
  let best = ranked[0].t;
  if (ranked[0].v >= 10000) return best;
  const work = budget(LOOKAHEAD);
  let top = -Infinity;
  for (const { t, v } of ranked.slice(0, 3)) {
    if (v < ranked[0].v - 10) break;
    const deeper = reply(t.pos, theirOff, work.spend);
    if (deeper === null) break;
    if (deeper > top) {
      top = deeper;
      best = t;
    }
  }
  return best;
}

/** A rough chance that the side about to throw wins from `pos`. */
export function odds(pos: number[], theirOff: number): number {
  let left = 0;
  for (let i = 1; i <= BAR; i++) if (pos[i] > 0) left += i * pos[i];
  const v = evaluate(pos, theirOff) + 4;
  const spread = 6 + left * 0.16;
  return 1 / (1 + Math.exp(-v / spread));
}

/** `need` and `theirNeed` are the points each side lacks. */
export function shouldDouble(p: number, cube: number, need: number, theirNeed: number) {
  // Behind with the opponent one away, doubling costs nothing.
  if (theirNeed <= cube && need > cube) return true;
  return p > 0.68;
}

export function shouldTake(p: number, cube: number, need: number, theirNeed: number) {
  if (theirNeed <= cube) return true;
  return p > (need <= cube * 2 ? 0.2 : 0.25);
}
