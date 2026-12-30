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
