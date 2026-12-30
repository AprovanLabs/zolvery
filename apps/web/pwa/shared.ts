// What the page and the service worker agree on.
import type { GameDetail } from 'zolvery/platform';

/** Generated at build time. */
export interface Build {
  id: string;
  /** Files stored when the worker installs. */
  precache: string[];
  /** Other files of this build, stored once used. */
  lazy: string[];
}

export const LIMITS = {
  /** Recently played games kept without asking. */
  recent: 6,
  /** Games a player chose to keep. */
  kept: 20,
  /** Games remembered as needing a connection. */
  onlineOnly: 200,
  gameBytes: 8 * 1024 * 1024,
};

/** Status of the offline answer for a game that can't be played on a device. */
export const ONLINE_ONLY = 409;

export interface SavedGame {
  game: GameDetail;
  /** Chosen by the player, so newer games never push it out. */
  kept: boolean;
  at: number;
  bytes: number;
}

export type Ask =
  | { type: 'build' }
  | { type: 'activate' }
  | { type: 'list' }
  /** `keep` is true to keep, false to stop keeping, absent for a game just played. */
  | { type: 'save'; slug: string; keep?: boolean }
  | { type: 'remove'; slug: string }
  | { type: 'sync' };

export type Answer = { ok: true; build: string; games: SavedGame[] } | { ok: false; error: string };

/** Sent by the worker when it starts or stops answering from this device. */
export interface Reach {
  type: 'reach';
  offline: boolean;
}
