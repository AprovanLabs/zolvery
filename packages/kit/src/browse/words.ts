// Words for counts and for how often a game renews.
import type { Cadence } from '../runtime/manifest';

export const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

/** "1 game", "12 games" */
export const plural = (n: number, word: string, many = `${word}s`) =>
  `${number.format(n)} ${n === 1 ? word : many}`;

/** What a game that renews on this cadence is called. */
export const CADENCE_LABELS: Record<Cadence, string> = {
  day: 'Daily',
  week: 'Weekly',
  month: 'Monthly',
};
