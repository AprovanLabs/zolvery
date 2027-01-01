// Sides in a game. In a `coop` game every seat is on one side. In a game that
// declares `teams`, seats take turns across teams, so seat `n` plays for team
// `n % count`, and choosing teams before a match only arranges seats. No Date,
// no DOM.
import type { CoopOutcome, Result, Seat } from '../api';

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

/**
 * The seats that truly won: a lone winner, everyone on the winning team, or
 * everyone after a cooperative win.
 */
export function victors(
  { winners, coop }: Pick<Result, 'winners' | 'coop'>,
  seats: number,
  teams?: readonly string[],
): Seat[] {
  if (coop) return coop === 'won' ? [...winners] : [];
  if (winners.length === 1) return [...winners];
  return teams && winningTeam(winners, seats, teams.length) >= 0 ? [...winners] : [];
}

/**
 * The result of a game every seat plays together. Pass true when all won,
 * false when all lost, or `done` when there was nothing to win or lose.
 * Declare `coop: true` on the game too, so setup and tables treat players as teammates.
 */
export function coopResult(seats: number, outcome: boolean | CoopOutcome, label?: string): Result {
  const coop = typeof outcome === 'boolean' ? (outcome ? 'won' : 'lost') : outcome;
  const winners = coop === 'won' ? teamSeats(0, seats, 1) : [];
  return label === undefined ? { winners, coop } : { winners, label, coop };
}

const SAID: Record<CoopOutcome, [alone: string, together: string]> = {
  won: ['You won', 'You won together'],
  lost: ['You lost', 'You lost together'],
  done: ['Game over', 'Game over'],
};

/**
 * How a cooperative match ended, in words for its players: "You won together",
 * "You lost together", "Game over", or "Game ended early" after a forfeit.
 */
export function coopVerdict(result: Pick<Result, 'coop' | 'forfeit'>, seats: number): string {
  if (result.forfeit !== undefined) return 'Game ended early';
  return SAID[result.coop ?? 'done'][seats > 1 ? 1 : 0];
}

/** How a cooperative match ended, for someone watching: "Won together". */
export function coopHeadline(result: Pick<Result, 'coop' | 'forfeit'>, seats: number): string {
  const said = coopVerdict(result, seats).replace(/^You /, '');
  return said[0].toUpperCase() + said.slice(1);
}
