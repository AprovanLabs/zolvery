// Feedback players send about a game, read by moderators.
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

/** `POST /api/games/:slug/feedback`, allowed by `game.feedback`. */
export interface NewFeedback {
  text: string;
  /** The version on screen. */
  version: string;
  viewport: Viewport;
  /** A JPEG in base64. */
  shot?: string;
}

/** One piece of feedback as moderators see it. */
export interface Feedback {
  id: number;
  game: { slug: string; name: string; gone?: true };
  version: string;
  /** True while `version` is the game's current one. */
  current: boolean;
  viewport: Viewport;
  text: string;
  /** Null for someone who wasn't signed in. */
  by: Person | null;
  at: number;
  /** Address of the screenshot, for moderators only. */
  shot: string | null;
}

/** `GET /api/feedback?before=<id>`, newest first. `POST /api/feedback/:id/delete` removes one. */
export interface FeedbackList {
  items: Feedback[];
  /** How many are kept in all. */
  total: number;
  /** Pass as `before` for older ones. */
  more: number | null;
}
