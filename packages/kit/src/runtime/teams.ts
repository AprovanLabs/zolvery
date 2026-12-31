// Teams in a game. In a game that declares `teams`, seats take turns across
// teams, so seat `n` plays for team `n % count`, and choosing teams before a
// match only arranges seats. No Date, no DOM.
import type { Result, Seat } from '../api';

/** Names of the teams, in the order of the kit's seat colors. */
export const TEAM_NAMES = ['Blue', 'Orange', 'Green', 'Purple', 'Pink', 'Teal'];

/**
 * How seats split into teams: a number of teams that seats take turns across,
 * or the team of each seat, which allows teams of any size.
 */
export type TeamSplit = number | readonly number[];

/** The team `seat` plays for. -1 when a list gives it none. */
export const teamOf = (seat: Seat, split: TeamSplit = 2): number =>
  typeof split === 'number' ? seat % split : (split[seat] ?? -1);

/** Every seat on `team` in a match of `seats` seats. */
export function teamSeats(team: number, seats: number, split: TeamSplit = 2): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < seats; i++) if (teamOf(i, split) === team) out.push(i);
  return out;
}

/** The result when `team` wins. -1 is a draw. */
export function teamWins(
  team: number,
  seats: number,
  label?: string,
  split: TeamSplit = 2,
): Result {
  const winners = team < 0 ? [] : teamSeats(team, seats, split);
  return label === undefined ? { winners } : { winners, label };
}

/** The one team whose seats, and only whose seats, won. -1 otherwise. */
export function winningTeam(winners: readonly Seat[], seats: number, split: TeamSplit): number {
  if (!winners.length || winners.length === seats) return -1;
  const team = teamOf(winners[0], split);
  if (team < 0) return -1;
  const all = teamSeats(team, seats, split);
  return all.length === winners.length && all.every((s) => winners.includes(s)) ? team : -1;
}

/** The seats that truly won: a lone winner, or everyone on the winning team. */
export function victors(
  winners: readonly Seat[],
  seats: number,
  teams?: readonly string[],
): Seat[] {
  if (winners.length === 1) return [...winners];
  return teams && winningTeam(winners, seats, teams.length) >= 0 ? [...winners] : [];
}
