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
  /** The most a plan may let them keep. */
  mostKept: 50,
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

const FRAME = /^(https?:\/\/[a-z0-9.-]+(?::\d+)?)?\/f\/[0-9a-f]{32}$/;

/** Whether `src` is the address of a published frame. */
export const isFrame = (src: string) => FRAME.test(src);

/** The separate origin a frame is served from, or null for the app's own. */
export const frameOriginOf = (src: string) => FRAME.exec(src)?.[1] ?? null;

export type Ask =
  | { type: 'build' }
  | { type: 'activate' }
  | { type: 'list' }
  /** `keep` is true to keep, false to stop keeping, absent for a game just played. */
  | { type: 'save'; slug: string; keep?: boolean; most?: number }
  | { type: 'remove'; slug: string }
  /** `held` lists the frames still stored on the frame origin. */
  | { type: 'sync'; held?: string[] };

export type Answer =
  | {
      ok: true;
      build: string;
      games: SavedGame[];
      frameOrigin: string | null;
      /** Set by workers that show notifications. */
      push?: true;
    }
  | { ok: false; error: string };

/**
 * Sent by the worker while it works on a request. Only a page can store a
 * frame on a separate frame origin.
 */
export interface StoreFrame {
  store: string;
}
/** The page's reply. `error` is a `FrameCacheErrorCode`. */
export type FrameStored = { bytes: number } | { error: string };

/** Sent by the worker when the player taps a notification. */
export interface Opened {
  type: 'open';
  path: string;
}

/** Sent by the worker when a stored game may have been withdrawn. */
export interface Stale {
  type: 'stale';
  /** The one game the server refused, when that is what gave it away. */
  slug?: string;
}

/** Sent by the worker when it starts or stops answering from this device. */
export interface Reach {
  type: 'reach';
  offline: boolean;
}
