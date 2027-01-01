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
  /** An example from the game, held under no account. */
  example?: true;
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
  apply(result: Finished): Promise<void>;
  list(query: RankQuery): Promise<Ranked[]>;
  /** How many players are ranked. */
  count?(ref: BoardRef): Promise<number>;
  /** One player's place, or null when unranked. */
  standing?(ref: BoardRef, player: string): Promise<Ranked | null>;
  /** One player's place on each of these boards, read together. */
  standings?(refs: readonly BoardRef[], player: string): Promise<(Ranked | null)[]>;
  /** Hides or restores a player's result. False when there is none. */
  hide?(ref: BoardRef, player: string, hidden: boolean): Promise<boolean>;
  /** One player's result, ranked or not and hidden or not. */
  find?(ref: BoardRef, player: string): Promise<Held | null>;
  /** Removes everything held for a player, inside the transaction deleting the account. */
  forget?(player: string): Promise<void>;
  /**
   * The same in bounded batches (`inBatches`), outside any transaction. Safe to repeat.
   * Needed by any ranking that may hold more rows for one player than a transaction
   * may change (`BUDGET.db.txRows`). Boards runs it for every registered ranking.
   */
  drain?(player: string): Promise<void>;
}

/** A stored result as moderators see it. */
export interface Held {
  player: string;
  value: number;
  entry?: Json;
  hidden: boolean;
  /** An example from the game, held under no account. */
  example?: true;
}

/** An entry offered to a voter. */
export interface BallotEntry {
  id: string;
  entry: Json;
  /** This voter's vote, if any. */
  mine: number | null;
  example?: true;
}

export interface Ballot {
  entries: BallotEntry[];
  /** Votes this voter has left in the period. */
  left: number;
  /** The voter's own entry, if any. */
  own: Json | null;
  /** Votes the voter's own entry has received. */
  ownVotes?: number;
  /** True when the voter must enter first. */
  locked?: true;
}

/** A ranking whose values come from other players' votes. */
export interface VoteRanking extends Ranking {
  /**
   * `review` shows entries even to a voter who must enter first. `skip` leaves
   * out entries by these players.
   */
  ballot(
    ref: BoardRef,
    voter: string | null,
    limit: number,
    review?: boolean,
    skip?: ReadonlySet<string>,
  ): Promise<Ballot>;
  /** The player behind an entry, for moderation. */
  owner?(ref: BoardRef, entry: string): Promise<string | null>;
  /** Casts or changes a vote. Throws an `HttpError` when refused. */
  vote(ref: BoardRef, voter: string, entry: string, value: number): Promise<void>;
}

export const isVoteRanking = (r: Ranking): r is VoteRanking => 'vote' in r;
