// The Yacht Dice score sheet. Categories are numbered in sheet order.

export const CATEGORIES = [
  { id: 'ones', name: 'Ones', short: 'Ones' },
  { id: 'twos', name: 'Twos', short: 'Twos' },
  { id: 'threes', name: 'Threes', short: 'Threes' },
  { id: 'fours', name: 'Fours', short: 'Fours' },
  { id: 'fives', name: 'Fives', short: 'Fives' },
  { id: 'sixes', name: 'Sixes', short: 'Sixes' },
  { id: 'pair', name: 'One pair', short: 'One pair' },
  { id: 'twoPairs', name: 'Two pairs', short: 'Two pairs' },
  { id: 'threeKind', name: 'Three of a kind', short: '3 of a kind' },
  { id: 'fourKind', name: 'Four of a kind', short: '4 of a kind' },
  { id: 'smallStraight', name: 'Small straight', short: 'Sm. straight' },
  { id: 'largeStraight', name: 'Large straight', short: 'Lg. straight' },
  { id: 'fullHouse', name: 'Full house', short: 'Full house' },
  { id: 'chance', name: 'Chance', short: 'Chance' },
  { id: 'fiveKind', name: 'Five of a kind', short: '5 of a kind' },
] as const;

export type Category = (typeof CATEGORIES)[number]['id'];
export type Sheet = (number | null)[];

export const DICE = 5;
export const ROLLS = 3;
export const UPPER = 6;
export const FIVE_KIND = 14;
export const BONUS_AT = 63;
export const BONUS = 50;

export const categoryIndex = (id: unknown) => CATEGORIES.findIndex((c) => c.id === id);
export const emptySheet = (): Sheet => CATEGORIES.map(() => null);

/** How many dice show each face, indexed by face. */
export function count(dice: readonly number[]): number[] {
  const n = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) n[d]++;
  return n;
}

/** What a hand of counted dice scores in every category. */
export function scoreCounts(n: readonly number[]): number[] {
  let sum = 0;
  let pair = 0;
  let second = 0;
  let three = 0;
  let four = 0;
  let five = false;
  let run = 0;
  for (let f = 6; f >= 1; f--) {
    const k = n[f];
    if (!k) continue;
    sum += f * k;
    if (k === 1) run++;
    if (k >= 2) {
      if (pair) second = f;
      else pair = f;
    }
    if (k >= 3) three = f;
    if (k >= 4) four = f;
    if (k === 5) five = true;
  }
  return [
    n[1],
    n[2] * 2,
    n[3] * 3,
    n[4] * 4,
    n[5] * 5,
    n[6] * 6,
    pair * 2,
    second ? (pair + second) * 2 : 0,
    three * 3,
    four * 4,
    run === 5 && !n[6] ? 15 : 0,
    run === 5 && !n[1] ? 20 : 0,
    three && second ? sum : 0,
    sum,
    five ? 50 : 0,
  ];
}

export const scores = (dice: readonly number[]) => scoreCounts(count(dice));

export function upper(sheet: Sheet): number {
  let sum = 0;
  for (let i = 0; i < UPPER; i++) sum += sheet[i] ?? 0;
  return sum;
}

export const bonus = (sheet: Sheet) => (upper(sheet) >= BONUS_AT ? BONUS : 0);

export function total(sheet: Sheet): number {
  let sum = bonus(sheet);
  for (const v of sheet) sum += v ?? 0;
  return sum;
}

export const filled = (sheet: Sheet) => sheet.filter((v) => v !== null).length;
export const isFull = (sheet: Sheet) => filled(sheet) === CATEGORIES.length;
