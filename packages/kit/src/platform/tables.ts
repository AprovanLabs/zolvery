import type { Settings } from '../api';
import type { LiveMatch } from './matches';

export interface TablePlayer {
  id: string;
  name: string;
  /** True while they have the table open. */
  here: boolean;
  /** True when they want to play the next match. */
  ready: boolean;
}

/**
 * An online table. `GET /api/tables/:id`, and every message on the WebSocket
 * `/api/live?table=<id>`.
 */
export interface Table {
  id: string;
  game: string;
  /** The game's current version, which the next match will use. */
  version: string;
  /** Grows with every change, so an older copy can be ignored. */
  rev: number;
  status: 'waiting' | 'playing' | 'over';
  /** The player who starts the first match. */
  host: string;
  settings: Settings;
  /** People at the table, in seating order. */
  players: TablePlayer[];
  /** Names of players from the latest match who have since left. */
  left: string[];
  /**
   * The current or latest match. Null before the first, when it ended without
   * a result, or when it can no longer be shown.
   */
  match: LiveMatch | null;
  /** Whether matches here count on leaderboards. */
  ranked: boolean;
  /** True when the leaderboards started over during this match, so it doesn't count. */
  reset: boolean;
  /** The player holding up the match, whom the viewer may declare forfeit from `at` on. */
  claim: { player: string; at: number } | null;
}

/** `GET /api/tables`. The signed-in player's tables that are waiting or playing. */
export interface TableSummary {
  id: string;
  game: string;
  status: 'waiting' | 'playing';
  /** Names of the other players. */
  others: string[];
  myTurn: boolean;
}

/** `POST /api/tables` */
export interface OpenTable {
  game: string;
  settings?: Settings;
}

/**
 * `POST /api/tables/:id/<action>`. Each answers with the `Table`, or null
 * after `leave`. `settings` takes `{ settings }`, `rematch` takes `{ ready }`,
 * and `forfeit` and `claim` take `{ match }`. Players may also ask for a
 * `rematch` during a match with `reset`, which replaces it once all agree.
 */
export type TableAction = 'join' | 'leave' | 'settings' | 'start' | 'rematch' | 'forfeit' | 'claim';

/** WebSocket close code sent when a table no longer exists. */
export const TABLE_GONE = 4404;
/** WebSocket close code sent when the viewer may no longer be at this table. */
export const TABLE_BARRED = 4403;
/** WebSocket close code sent when the table's game was removed. */
export const GAME_GONE = 4410;
/** WebSocket close code sent when the same player opened too many newer tabs. */
export const TABLE_ELSEWHERE = 4409;

export const tablePath = (id: string) => `/table/${encodeURIComponent(id)}`;
