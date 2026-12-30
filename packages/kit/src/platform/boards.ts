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
}

/** `GET /api/games/:slug/boards/:board/entries` */
export interface VoteSheet {
  board: ManifestBoard;
  endsAt: number | null;
  open: boolean;
  left: number;
  own: Json | null;
  entries: VoteEntry[];
}

/** `POST /api/games/:slug/boards/:board/entries/:entry` */
export interface CastVote {
  value: number;
}
