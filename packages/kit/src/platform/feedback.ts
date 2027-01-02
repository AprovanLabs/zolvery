// Feedback players send about a game, read by moderators and any triage tool the operator connects.
import type { GameMeta } from './discovery';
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

/**
 * One piece of feedback as the operator's triage tool reads it. It never says
 * who sent it. `at` is in milliseconds since 1970.
 */
export interface TriageFeedback extends Omit<Feedback, 'by' | 'shot' | 'mistake'> {
  /** Path of the screenshot, read with the same token. */
  shot: string | null;
  /** Set for a reported mistake, with the day of the puzzle when it had one. */
  mistake: { day: string | null } | null;
}

/** `GET /api/triage/feedback?after=<id>&limit=<n>&mistakes=1`, oldest first. */
export interface TriagePage {
  items: TriageFeedback[];
  /** Pass as `after` next time. Stays the same when nothing new came. */
  next: number;
  /** True when more is waiting already. */
  hasMore: boolean;
}

/** What the webhook posts once new feedback is stored. Ids only. */
export interface TriageEvent {
  type: 'feedback.created';
  /** The oldest and newest ids this covers, both included. */
  firstId: number;
  lastId: number;
}
