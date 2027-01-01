// How many people play a game, as players think of it. Seats are how the
// engine runs a match: a group around one device shares a single seat. Every
// surface that shows, filters, or searches by players reads this instead.
import type { Scoring } from '../api';
import type { Manifest } from '../runtime/protocol';
import type { Tag } from './tags';

export interface Players {
  min: number;
  max: number;
  /** True for people in one room sharing a device. */
  inPerson: boolean;
  /** True when the game is played in teams. */
  teams: boolean;
  /** One person may play. */
  solo: boolean;
  /** Several people may play. */
  multiplayer: boolean;
  /** How they play, such as "In person · Team". Empty for an ordinary game. */
  kind: string;
  /** "2–8 players" */
  count: string;
  /** Kind and count together: "In person · Team · 2–8 players". */
  label: string;
}

/** What a game offers each way of keeping score in a group. */
export const SCORING_NAMES: Record<Scoring, string> = {
  players: 'Each player',
  teams: 'Teams',
  together: 'Together',
};

/** "1 player", "4 players", or "2–8 players". */
export function playerCount(min: number, max = min): string {
  if (min !== max) return `${min}–${max} players`;
  return min === 1 ? '1 player' : `${min} players`;
}

/** Who plays a game. Read this wherever players learn how many can play. */
export function playersOf({
  seats,
  group,
  teams: sides,
}: Pick<Manifest, 'seats' | 'group' | 'teams'>): Players {
  const { min, max } = group ?? seats;
  const teams = !!sides || !!group?.scoring.includes('teams');
  const kind = group ? `In person · ${teams ? 'Team' : 'Group'}` : '';
  const count = playerCount(min, max);
  return {
    min,
    max,
    inPerson: !!group,
    teams,
    solo: min === 1,
    multiplayer: max > 1,
    kind,
    count,
    label: kind ? `${kind} · ${count}` : count,
  };
}

/** Whether `n` people can play, or with `more`, `n` or more. */
export const fitsPlayers = ({ min, max }: Pick<Players, 'min' | 'max'>, n: number, more = false) =>
  more ? max >= n : min <= n && n <= max;

/** Tags that describe this kind of play, whether or not a listing names them. */
export function playerTags(p: Players): Tag[] {
  return [...(p.inPerson ? ['in-person' as const] : []), ...(p.teams ? ['teams' as const] : [])];
}

/** A chosen group in a few words: "5 players", "6 players · 2 teams", "2 teams", or "Together". */
export function groupWords(g: { players: readonly unknown[]; teams: readonly unknown[] }): string {
  if (!g.players.length) return g.teams.length ? `${g.teams.length} teams` : SCORING_NAMES.together;
  const n = playerCount(g.players.length);
  return g.teams.length ? `${n} · ${g.teams.length} teams` : n;
}
