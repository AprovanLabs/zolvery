import type { BoardEntry, Json, ManifestBoard } from 'zolvery/runtime';

/** One finished match, as a ranking sees it. */
export interface Finished {
  game: string;
  match: string;
  board: ManifestBoard;
  /** Key from `periodKey`, possibly suffixed after a reset. Treat it as opaque. */
  period: string;
  /** Server-measured duration. */
  durationMs: number;
  entries: (BoardEntry & { player: string; name?: string })[];
}

export interface Ranked {
  rank: number;
  player: string;
  value: number;
  /** Name stored with the result. */
  name?: string;
  /** Milliseconds, on boards that break ties by time. */
  time?: number;
  /** For vote boards. */
  entry?: Json;
  votes?: number;
}

/** One period of one board. */
export interface BoardRef {
  game: string;
  board: ManifestBoard;
  period: string;
}

export interface RankQuery extends BoardRef {
  limit: number;
  /** Also include this player's neighborhood. */
  around?: string;
}

/** A way to combine results across players, registered by name. */
export interface Ranking {
  apply(result: Finished): void;
  list(query: RankQuery): Ranked[];
  /** How many players are ranked. */
  count?(ref: BoardRef): number;
  /** One player's place, or null when unranked. */
  standing?(ref: BoardRef, player: string): Ranked | null;
  /** Hides or restores a player's result. False when there is none. */
  hide?(ref: BoardRef, player: string, hidden: boolean): boolean;
  /** Removes everything held for a player. */
  forget?(player: string): void;
}

/** An entry offered to a voter. */
export interface BallotEntry {
  id: string;
  entry: Json;
  /** This voter's vote, if any. */
  mine: number | null;
}

export interface Ballot {
  entries: BallotEntry[];
  /** Votes this voter has left in the period. */
  left: number;
  /** The voter's own entry, if any. */
  own: Json | null;
}

/** A ranking whose values come from other players' votes. */
export interface VoteRanking extends Ranking {
  ballot(ref: BoardRef, voter: string | null, limit: number): Ballot;
  /** Casts or changes a vote. Throws an `HttpError` when refused. */
  vote(ref: BoardRef, voter: string, entry: string, value: number): void;
}

export const isVoteRanking = (r: Ranking): r is VoteRanking => 'vote' in r;
