import type { PlayCount, StatsSummary } from 'zolvery/platform';
import { plural } from '../boards/format';

export const count = (n: number) => n.toLocaleString();
export const rate = ({ plays, finished }: PlayCount) =>
  plays ? `${Math.round((Math.min(finished, plays) / plays) * 100)}%` : '–';

/** One line for a list, such as "12 plays · 75% finished · 1 error". */
export function line(s: StatsSummary) {
  const parts = s.plays ? [plural(s.plays, 'play'), `${rate(s)} finished`] : ['No plays yet'];
  if (s.errors) parts.push(plural(s.errors, 'error'));
  return parts.join(' · ');
}
