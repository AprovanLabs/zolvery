// What other features may learn about tables. See docs/decisions/0050-unhurried-tables.md.
import type { IncomingMessage } from 'node:http';
import type {
  Actor,
  GameDetail,
  OpenTable,
  Table,
  TableBrief,
  TablePace,
  TableSummary,
} from 'zolvery/platform';
import type { Settings } from 'zolvery/runtime';
import { serviceKey } from '../core/app';
import type { MatchRecord } from '../matches/service';

/** Something that happened at a table. */
export type Happening =
  /** `player` sat down. */
  | { kind: 'joined'; player: string }
  /** `from` invited `player`. */
  | { kind: 'invited'; player: string; from: string }
  /** A match began. `by` is the player whose action started it. */
  | { kind: 'started'; by: string | null }
  /** The turn passed to `players`, who couldn't move before. */
  | { kind: 'turn'; players: string[] }
  /** The match ended with a result. `by` is who ended it, when known. */
  | { kind: 'over'; by: string | null }
  /** `player` asked for a rematch. */
  | { kind: 'rematch'; player: string }
  /** A matched real-time match closed before it began. `came` are the players who arrived. */
  | { kind: 'missed'; came: string[] };

/** `table` is how the table stood right after. */
export type TableEvent = Happening & { table: TableBrief };

/** How the table of an event was set up, and when its match began and last moved before. */
export interface TableSetup {
  ranked: boolean;
  startedAt: number | null;
  /** For `turn` and `over`, when the move before was made. */
  before: number | null;
}

/** One of a player's unhurried tables and its latest match. */
export interface RecentTable {
  /** Always has a `match`. */
  brief: TableBrief;
  /** The game's current version. The match may run an earlier one. */
  game: GameDetail;
  /** True for every match that isn't casual, even one that outlived a reset of the boards. */
  ranked: boolean;
  /** When the match ended, or null while it goes on. */
  ended: number | null;
  /** Whether `rematch` could work now and the player hasn't asked yet. */
  rematch: boolean;
}

/** Players to seat together at a new table. */
export interface Gathering {
  game: string;
  /** Account ids, in seating order. */
  players: string[];
  settings: Settings;
  pace: TablePace;
  ranked: boolean;
}

/** Tables, for other features. Every check the HTTP API makes applies here too. */
export interface Tables {
  /** Where a table stands, as `actor` may see it. Null when it is gone or closed to them. */
  brief(actor: Actor, id: string): Promise<TableBrief | null>;
  /**
   * The same with the game and the match record, which holds secrets. A
   * match devices run alone comes without `match`.
   */
  read(
    actor: Actor,
    id: string,
  ): Promise<{ brief: TableBrief; game: GameDetail; record: MatchRecord | null } | null>;
  /** Hears what happens at every table, in order. */
  on(fn: (event: TableEvent, setup: TableSetup) => void | Promise<void>): () => void;
  /** Resolves once listeners have heard everything that happened so far. */
  told(): Promise<void>;
  /** Whether `player` has the table in sight now. */
  here(id: string, player: string): boolean;
  /** The player's waiting and playing tables. */
  list(actor: Actor): Promise<TableSummary[]>;
  open(actor: Actor, o: Partial<OpenTable>): Promise<Table>;
  /**
   * Seats players at a new table nobody else can join and starts its first match on
   * the server, or for a real-time game through it. Returns the table's id. Throws,
   * leaving nothing behind, when it can't.
   */
  gather(g: Gathering): Promise<string>;
  /** How many more real-time matches `gather` can start now. */
  realtimeRoom(): number;
  /** Why `player` can't be seated at another table of this pace now, or null. */
  refusal(player: string, pace: TablePace): Promise<string | null>;
  /**
   * Unhurried tables where `actor` sits and plays in a match the server runs:
   * those going on and those that ended since `endedSince`. Newest
   * `brief.match.at` first. Runs no rules. Leaves out tables closed to them
   * and matches with anyone either side blocked.
   */
  recent(actor: Actor, o: { endedSince: number; limit: number }): Promise<RecentTable[]>;
  /**
   * Asks for a rematch after `match`, with the checks and limits of the HTTP
   * API. Does nothing when the player already asked, or when the table has
   * moved on to another match, kind of table, or settings.
   */
  rematch(actor: Actor, req: IncomingMessage, id: string, match: string): Promise<void>;
}
export const TABLES = serviceKey<Tables>('tables');

/** Hears each table opened from a game's chat preset, as the iMessage app does. */
export const CHAT_OPENED = serviceKey<(table: Table) => void>('chat-opened');

/** People who may move in a match. */
export const upNow = (r: MatchRecord | null): string[] =>
  r?.status === 'open' && r.match ? r.match.turn.flatMap((s) => r.seats[s]?.player ?? []) : [];
