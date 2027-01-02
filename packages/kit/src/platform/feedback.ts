// Feedback players send about a game, read by moderators.
import type { GameMeta } from './discovery';
import type { FlagClient } from './flags';
import type { Person } from './moderation';

export const FEEDBACK = {
  /** Characters of one message. */
  textMax: 2000,
  /** Bytes of one screenshot, a JPEG. */
  shotBytes: 240 * 1024,
  /** Pixels along the longer side of a screenshot. */
  shotSide: 1600,
  /** Days feedback is kept. */
  keepDays: 90,
} as const;

/** The window the player saw the game in, in CSS pixels. */
export interface Viewport {
  width: number;
  height: number;
  /** Device pixels per CSS pixel. */
  scale: number;
}

/**
 * Where and on what a player sent feedback. The server reads most of it from the request.
 * Null marks what couldn't be told.
 */
export interface FeedbackMeta {
  /** The website, a phone app, or `other`, as `CLIENT_HEADER` names it. */
  platform: FlagClient['platform'];
  /** The operating system, with its version where the user agent tells it, such as `iOS 17.5`. */
  os: string | null;
  /** The browser and its version, such as `Chrome 140`, or `WebKit` in the iOS app. */
  browser: string | null;
  /** The phone app's release, such as `1.2`. */
  appVersion: string | null;
  /** The short commit the page was built from. */
  commit: string | null;
  /** The game version on screen. */
  gameVersion: string;
}

/**
 * Whether players are invited to report mistakes in a game's answers: trivia
 * games, and word games whose daily puzzles are written ahead.
 */
export const takesMistakes = (game: {
  meta?: GameMeta;
  data?: true;
  manifest: { daily: unknown };
}) =>
  game.meta?.category === 'trivia' ||
  (game.meta?.category === 'word' && !!game.data && !!game.manifest.daily);

/** `POST /api/games/:slug/feedback`, allowed by `game.feedback`. */
export interface NewFeedback {
  text: string;
  /** The version on screen. */
  version: string;
  viewport: Viewport;
  /** The commit the page was built from. The server works out the rest of `FeedbackMeta`. */
  commit?: string;
  /** A JPEG in base64. */
  shot?: string;
  /** Set when reporting a mistake in the game's content. `match` is the server match played. */
  mistake?: { match?: string };
}

/** One piece of feedback as moderators see it. */
export interface Feedback {
  id: number;
  game: { slug: string; name: string; gone?: true };
  version: string;
  /** True while `version` is the game's current one. */
  current: boolean;
  viewport: Viewport;
  /** Null for feedback sent before this was kept. */
  meta: FeedbackMeta | null;
  text: string;
  /** Null for someone who wasn't signed in. */
  by: Person | null;
  at: number;
  /** Address of the screenshot, for moderators only. */
  shot: string | null;
  /** Set for a reported mistake, with the day of the puzzle when it had one. */
  mistake?: { day: string | null };
}

/** `GET /api/feedback?before=<id>&mistakes=1`, newest first. `POST /api/feedback/:id/delete` removes one. */
export interface FeedbackList {
  items: Feedback[];
  /** How many are kept in all. */
  total: number;
  /** Pass as `before` for older ones. */
  more: number | null;
}
