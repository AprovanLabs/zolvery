// Plain words about a table, for previews and alerts.
import type { TableBrief } from 'zolvery/platform';
import { coopHeadline } from 'zolvery/runtime';

const list = new Intl.ListFormat('en', { type: 'conjunction' });
export const names = (all: readonly string[]) =>
  list.format(all.length > 3 ? [...all.slice(0, 2), `${all.length - 2} others`] : all);

/** One line of at most `max` characters. */
export const clip = (s: string, max: number) => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
};

type Played = NonNullable<TableBrief['match']>;
export const seated = (m: Played, seats: readonly number[]) => seats.map((s) => m.seats[s].name);

/** "Ada vs Bo", "Ada and Bo" on one side, or "Ada, Bo, and Cy". */
export const lineup = (m: Played) =>
  m.seats.length === 2 && !m.coop
    ? `${m.seats[0].name} vs ${m.seats[1].name}`
    : names(m.seats.map((s) => s.name));

/** "Ada won", "It's a draw", or "Won together". */
export function outcome(m: Played): string {
  if (m.outcome) return coopHeadline({ coop: m.outcome, forfeit: m.forfeit }, m.seats.length);
  const won = m.winners ?? [];
  if (!won.length || won.length === m.seats.length) return "It's a draw";
  return `${names(seated(m, won))} won`;
}
