import type { Json } from '../api';
import type { ManifestBoard } from '../runtime/protocol';

export interface Standing {
  rank: number;
  player: string;
  name: string;
  value: number;
  /** Milliseconds, on boards that break ties by time. */
  time?: number;
  /** For vote boards. */
  entry?: Json;
  votes?: number;
  /** True for an example from the game. `player` is then no account. */
  example?: true;
}

/** `GET /api/games/:slug/boards/:board?day=YYYY-MM-DD&limit=n` */
export interface Leaderboard {
  board: ManifestBoard;
  /** Null outside the board's season. */
  period: string | null;
  /** When the period ends, in epoch milliseconds. */
  endsAt: number | null;
  total: number;
  /** Top entries, then the viewer's neighborhood. */
  rows: Standing[];
  me: Standing | null;
}

/** `GET /api/games/:slug/boards` */
export interface BoardOverview {
  board: ManifestBoard;
  total: number;
  me: Standing | null;
}

export interface VoteEntry {
  id: string;
  entry: Json;
  mine: number | null;
  example?: true;
}

/** `GET /api/games/:slug/boards/:board/entries` */
export interface VoteSheet {
  board: ManifestBoard;
  endsAt: number | null;
  open: boolean;
  left: number;
  own: Json | null;
  /** Votes the viewer's own entry has received. */
  ownVotes?: number;
  /** True when the viewer must enter before voting. */
  locked?: true;
  /** Entries still to rate come first, players' before examples. */
  entries: VoteEntry[];
}

/** `POST /api/games/:slug/boards/:board/entries/:entry` */
export interface CastVote {
  value: number;
}

/** How many places at the top of a public leaderboard are celebrated. */
export const TOP_PLACES = 5;

/** Whether a place on a leaderboard is one to celebrate and share. */
export const isTopPlace = (s: Pick<Standing, 'rank' | 'example'> | null | undefined) =>
  !!s && !s.example && s.rank >= 1 && s.rank <= TOP_PLACES;

/** "1st", "2nd", "3rd", "4th". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens > 10 && tens < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${end}`;
}

/** Durations on leaderboards are milliseconds. */
export function boardTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (ms < 10_000) return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}
