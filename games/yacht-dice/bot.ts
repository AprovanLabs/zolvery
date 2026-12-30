import type { Random, Strength } from 'zolvery';
import {
  BONUS,
  BONUS_AT,
  count,
  DICE,
  ROLLS,
  type Sheet,
  scoreCounts,
  UPPER,
  upper,
} from './sheet';

// Roughly what each category earns in a good game. A score is worth what it
// adds beyond this.
const PAR = [2.2, 5.2, 8.4, 12, 15.5, 19, 9.5, 16.5, 12, 11.5, 11, 15, 19, 22.5, 15];

export type Choice = { score: number } | { keep: number[] };

/** The worth of every score in every open category, given the sheet so far. */
function valuer(sheet: Sheet, care: number) {
  const open: number[] = [];
  let parLeft = 0;
  for (let i = 0; i < sheet.length; i++) {
    if (sheet[i] !== null) continue;
    open.push(i);
    if (i < UPPER) parLeft += (i + 1) * 3;
  }
  const have = upper(sheet);
  const slack = have + parLeft - BONUS_AT;
  // Chasing the bonus matters most when it is within reach but not secured.
  const chase = have >= BONUS_AT || parLeft === 0 || slack < -15 ? 0 : slack > 12 ? 0.8 : 2.2;
  const offset = PAR.map((p) => -p * care);

  const worth = (c: number, v: number) => {
    let w = v + offset[c];
    if (c < UPPER && chase) {
      const need = BONUS_AT - have;
      const rest = parLeft - (c + 1) * 3;
      if (v >= need) w += chase > 1 ? 22 : 6;
      else if (rest === 0) w -= BONUS * 0.3 * chase;
      else w += (v - (c + 1) * 3) * chase;
    }
    return w;
  };

  const best = (s: readonly number[]) => {
    let top = -Infinity;
    for (let i = 0; i < open.length; i++) {
      const c = open[i];
      const w = worth(c, s[c]);
      if (w > top) top = w;
    }
    return top;
  };
  const pick = (s: readonly number[]) => {
    let at = open[0];
    for (const c of open) if (worth(c, s[c]) > worth(at, s[at])) at = c;
    return at;
  };
  return { best, pick };
}

interface Outcome {
  add: number[];
  weight: number;
}

const FACT = [1, 1, 2, 6, 24, 120];

/** Every distinct way `k` dice can fall, weighted by how often. */
function outcomes(k: number): Outcome[] {
  const out: Outcome[] = [];
  const add = [0, 0, 0, 0, 0, 0, 0];
  const walk = (face: number, left: number, weight: number) => {
    if (face === 7) {
      if (!left) out.push({ add: add.slice(), weight });
      return;
    }
    for (let i = 0; i <= left; i++) {
      add[face] = i;
      walk(face + 1, left - i, weight / FACT[i]);
    }
    add[face] = 0;
  };
  walk(1, k, FACT[k]);
  return out;
}

/** Every distinct set of dice that could be kept, without keeping all five. */
function keeps(n: number[]): number[][] {
  const out: number[][] = [];
  const keep = [0, 0, 0, 0, 0, 0, 0];
  const walk = (face: number, kept: number) => {
    if (face === 7) {
      if (kept < DICE) out.push(keep.slice());
      return;
    }
    for (let i = 0; i <= n[face]; i++) {
      keep[face] = i;
      walk(face + 1, kept + i);
    }
    keep[face] = 0;
  };
  walk(1, 0);
  return out;
}

function indices(dice: readonly number[], keep: number[]): number[] {
  const left = keep.slice();
  return dice.flatMap((d, i) => (left[d]-- > 0 ? [i] : []));
}

const size = (n: number[]) => n.reduce((a, b) => a + b, 0);

function lookahead(dice: number[], rolls: number, sheet: Sheet): Choice {
  const n = count(dice);
  const now = scoreCounts(n);
  const { best, pick } = valuer(sheet, 1);
  const stay: Choice = { score: pick(now) };
  if (rolls >= ROLLS) return stay;

  const memo = new Map<number, number>();
  const table: Outcome[][] = [];
  const hand = [0, 0, 0, 0, 0, 0, 0];
  let top = best(now);
  let chosen: number[] | null = null;

  for (const keep of keeps(n)) {
    const free = DICE - size(keep);
    table[free] ??= outcomes(free);
    let sum = 0;
    for (const { add, weight } of table[free]) {
      let key = 0;
      for (let f = 1; f <= 6; f++) {
        hand[f] = keep[f] + add[f];
        key = key * 6 + hand[f];
      }
      let w = memo.get(key);
      if (w === undefined) {
        w = best(scoreCounts(hand));
        memo.set(key, w);
      }
      sum += w * weight;
    }
    let expected = sum / 6 ** free;
    // A second reroll adds value, more so when many dice stay free.
    if (rolls === 1) expected += 3 + free * 0.8;
    if (expected > top + 0.01) {
      top = expected;
      chosen = keep;
    }
  }
  return chosen ? { keep: indices(dice, chosen) } : stay;
}

/** The face held most often, preferring the higher. */
function mainFace(n: number[], sheet: Sheet, smart: boolean) {
  let face = 0;
  let rank = -1;
  for (let f = 6; f >= 1; f--) {
    if (!n[f]) continue;
    const useful = !smart || sheet[f - 1] === null || sheet[6] === null || sheet[8] === null;
    const r = n[f] * 10 + f + (useful ? 6 : 0) + (smart && sheet[f - 1] === null ? 4 : 0);
    if (r > rank) {
      rank = r;
      face = f;
    }
  }
  return face;
}

function heuristic(
  dice: number[],
  rolls: number,
  sheet: Sheet,
  easy: boolean,
  random: Random,
): Choice {
  const n = count(dice);
  const now = scoreCounts(n);
  const { best, pick } = valuer(sheet, easy ? 0.35 : 0.8);
  const stay: Choice = { score: pick(now) };
  if (rolls >= ROLLS) return stay;
  const value = best(now);
  if (value >= (easy ? 6 : 5)) return stay;

  const keep = [0, 0, 0, 0, 0, 0, 0];
  if (!easy) {
    for (const [c, from] of [
      [11, 2],
      [10, 1],
    ]) {
      if (sheet[c] !== null) continue;
      let have = 0;
      for (let f = from; f < from + 5; f++) if (n[f]) have++;
      if (have === 4) {
        for (let f = from; f < from + 5; f++) if (n[f]) keep[f] = 1;
        return { keep: indices(dice, keep) };
      }
    }
    const pairs = [1, 2, 3, 4, 5, 6].filter((f) => n[f] >= 2);
    if (
      pairs.length === 2 &&
      n[pairs[0]] + n[pairs[1]] < DICE &&
      (sheet[7] === null || sheet[12] === null)
    ) {
      for (const f of pairs) keep[f] = n[f];
      return { keep: indices(dice, keep) };
    }
  }
  const face = mainFace(n, sheet, !easy);
  if (n[face] === DICE || (easy && random.next() < 0.15)) return stay;
  keep[face] = n[face];
  return { keep: indices(dice, keep) };
}

export function choose(
  dice: number[],
  rolls: number,
  sheet: Sheet,
  strength: Strength,
  random: Random,
): Choice {
  if (rolls === 0) return { keep: [] };
  if (strength === 'hard') return lookahead(dice, rolls, sheet);
  return heuristic(dice, rolls, sheet, strength === 'easy', random);
}
