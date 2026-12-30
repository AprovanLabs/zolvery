import type { BoardEntry, ManifestBoard } from 'zolvery/runtime';

/** One finished match, as a ranking sees it. */
export interface Finished {
  game: string;
  match: string;
  board: ManifestBoard;
  /** Key from `periodKey`. */
  period: string;
  /** Server-measured duration. */
  durationMs: number;
  entries: (BoardEntry & { player: string })[];
}

export interface Ranked {
  rank: number;
  player: string;
  value: number;
}

export interface RankQuery {
  game: string;
  board: ManifestBoard;
  period: string;
  limit: number;
  /** Also include this player's neighborhood. */
  around?: string;
}

/** A way to combine results across players, registered by name. */
export interface Ranking {
  apply(result: Finished): void;
  list(query: RankQuery): Ranked[];
}
