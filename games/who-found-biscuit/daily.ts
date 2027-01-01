// Which case each day gets. Cases added to the bank follow the first ones in
// each level, and days before `NEW_FROM` keep the case they always had.
import { dayNumber, type PuzzleBank, type Random, type Strength } from 'zolvery';

/** Cases in each level of the first bank, all set in the hand-drawn parks. */
export const FIRST_BANK: Record<Strength, number> = { easy: 200, medium: 400, hard: 200 };
/** The first day set in a generated park. */
export const NEW_FROM = '2027-01-02';

const wrap = (n: number, m: number) => ((n % m) + m) % m;

export function caseFor(bank: PuzzleBank, level: Strength, random: Random, day: string | null) {
  if (!day) return bank.pick(level, random);
  const n = dayNumber(day);
  const old = FIRST_BANK[level];
  const total = bank.count(level);
  const since = n - dayNumber(NEW_FROM);
  if (since < 0 || total <= old) return bank.get(level, wrap(n, old));
  // New cases come first, then the first bank carries on where it stopped.
  const k = since % total;
  const added = total - old;
  return bank.get(level, k < added ? old + k : wrap(dayNumber(NEW_FROM) + k - added, old));
}
