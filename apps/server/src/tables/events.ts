// What other features may learn about tables. See docs/decisions/0050-unhurried-tables.md.
import type {
  Actor,
  GameDetail,
  OpenTable,
  Table,
  TableBrief,
  TableSummary,
} from 'zolvery/platform';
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
  | { kind: 'rematch'; player: string };

/** `table` is how the table stood right after. */
export type TableEvent = Happening & { table: TableBrief };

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
  on(fn: (event: TableEvent) => void | Promise<void>): () => void;
  /** Resolves once listeners have heard everything that happened so far. */
  told(): Promise<void>;
  /** Whether `player` has the table in sight now. */
  here(id: string, player: string): boolean;
  /** The player's waiting and playing tables. */
  list(actor: Actor): Promise<TableSummary[]>;
  open(actor: Actor, o: Partial<OpenTable>): Promise<Table>;
}
export const TABLES = serviceKey<Tables>('tables');

/** People who may move in a match. */
export const upNow = (r: MatchRecord | null): string[] =>
  r?.status === 'open' && r.match ? r.match.turn.flatMap((s) => r.seats[s]?.player ?? []) : [];
