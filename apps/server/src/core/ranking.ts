import type { ConcernScores, GameSummary, OwnScreening, ScreeningVerdict } from 'zolvery/platform';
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
  entries: (BoardEntry & { player: string; name?: string; screened?: Screened })[];
  /** On `play` boards, the period the dealt entries came from. Without it judgments are dropped. */
  dealtFrom?: string;
}

/** Something a player made that others would see. */
export interface Submission {
  /** Who made it. Never sent to a model. */
  author: string;
  context: { game: string; about?: string; prompt?: string };
  text: string[];
}

/** What screening made of a submission. `pending` has no verdict yet. */
export type Screened = (ScreeningVerdict | { kind: 'pending' }) & {
  scores?: ConcernScores;
  model?: string;
};

/** Checks what players make before others see it, offered by the screening feature. */
export interface Screening {
  /** Whether anything is screened now. Answered from memory. */
  on(): boolean;
  /** Whether `author`'s submissions are screened now. */
  covers(author: string): Promise<boolean>;
  /** Whether every player's submissions in `game` are screened, so it may be public. */
  guards(game: Pick<GameSummary, 'ownerId' | 'playerContent'>): boolean;
  /** Hears that `guards()` may answer differently. */
  onChange(fn: () => void): () => void;
  /**
   * Never throws. Without `refusable` the caller can't turn the submission
   * away, and what would be refused is held.
   */
  screen(s: Submission, refusable?: boolean): Promise<Screened>;
  /** Hears that something was stored without a verdict. */
  waiting(): void;
  /** Hears that something was stored for a moderator. */
  held(urgent: boolean): void;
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
  /** On judged boards. */
  id?: string;
  sum?: number;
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
  /** On judged boards, the entry's id and whether reports hold it for review. */
  id?: string;
  held?: true;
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
  votes?: number;
  sum?: number;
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
  /** The link to the voter's own entry on a judged board. A held entry keeps it for withdrawal. */
  ownLink?: string;
  ownHidden?: true;
  ownGone?: 'held' | 'withdrawn' | 'pending';
  ownScreening?: OwnScreening;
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

/** An entry dealt into a match. */
export interface DealtEntry {
  id: string;
  entry: Json;
  secret: Json;
  group: string;
}

/** How to fill a ballot on a judged board. */
export interface DealOptions {
  /** The voter may judge without an entry of their own. */
  anyone: boolean;
  skip: ReadonlySet<string>;
  /** Only deal while some entry still needs votes. */
  needy?: boolean;
}

/** A vote ranking that judges boards with a style. See `VoteRules.style`. */
export interface JudgedRanking extends VoteRanking {
  /** The batch dealt to `voter`, dealing the next when it is used up. Null when `needy` finds none. */
  deal(ref: BoardRef, voter: string, o: DealOptions): Promise<Ballot | null>;
  /** An entry `voter` judged, with its tally. */
  answered(ref: BoardRef, voter: string, entry: string): Promise<BallotEntry | null>;
  /** The voter's own entry, and for `play` the entries they judged. */
  mine(ref: BoardRef, voter: string | null, skip?: ReadonlySet<string>): Promise<Ballot>;
  prompt(ref: BoardRef): Promise<Json | null>;
  /** Entries with too few votes to rank, with `first`'s leading, or the round's examples. */
  rest(ref: BoardRef, limit: number, first?: string, examples?: boolean): Promise<Ranked[]>;
  /** The period an entry of this board belongs to. */
  periodOf(game: string, board: string, entry: string): Promise<string | null>;
  /** Whether `player` has an entry in this round, hidden or not. */
  entered(ref: BoardRef, player: string): Promise<boolean>;
  /** Chooses entries for a match. */
  choose(ref: BoardRef, voter: string, skip: ReadonlySet<string>): Promise<DealtEntry[]>;
  /**
   * Counts the judgments matches left behind. `apply` stores them beside the
   * entry in one statement, so call this before reading a `play` board.
   */
  settle(): Promise<void>;
  /** Drops ballots of rounds that closed before `now`. */
  sweep(now: number): Promise<void>;
  /**
   * Removes up to `limit` of `voter`'s votes cast since `since` in rounds that
   * `open` says are still open. Returns how many went.
   */
  retract(
    voter: string,
    since: number,
    limit: number,
    open: (game: string, board: string, period: string) => boolean,
  ): Promise<number>;
}

export const isJudgedRanking = (r: Ranking | undefined): r is JudgedRanking => !!r && 'choose' in r;
