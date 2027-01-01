// Reports, moderation, and blocking.
import type { Json } from '../api';
import type { ManifestBoard } from '../runtime/protocol';
import type { Suggestion } from './assist';
import type { Action } from './can';

export type TargetKind = 'game' | 'entry' | 'player' | 'picture' | 'ai';

/**
 * Something players can report and moderators can hide. An entry is one
 * player's result on a board, named by `player`, or by `entry` on a ballot.
 * `picture` is one upload of a profile picture, named by its id.
 * `ai` is a suggestion from AI help, named by its `AssistJob`.
 */
export type Target =
  | { kind: 'game'; game: string }
  | { kind: 'player'; player: string }
  | { kind: 'picture'; picture: string }
  | { kind: 'ai'; job: string }
  | { kind: 'entry'; game: string; board: string; day?: string; player?: string; entry?: string };

/** The action that lets someone report each kind of target. */
export const REPORT_ACTION: Record<TargetKind, Action> = {
  game: 'game.report',
  entry: 'entry.report',
  player: 'player.report',
  // Whoever may report a player may report their picture.
  picture: 'player.report',
  ai: 'ai.report',
};

export const REASONS = {
  offensive: 'Offensive or hateful',
  harassment: 'Harassment or bullying',
  sexual: 'Sexual or violent content',
  personal: 'Personal information',
  spam: 'Spam or scam',
  cheating: 'Cheating',
  other: 'Something else',
} as const;
export type Reason = keyof typeof REASONS;
export const isReason = (r: unknown): r is Reason =>
  typeof r === 'string' && Object.hasOwn(REASONS, r);
export const REPORT_NOTE_MAX = 500;

/** `POST /api/reports` */
export interface NewReport {
  target: Target;
  reason: Reason;
  note?: string;
  /**
   * Also block the player behind it. On a judged board's ballot the author
   * stays anonymous until results are out. Other ballots refuse it.
   */
  block?: boolean;
}

export interface Person {
  id: string;
  name: string;
}

/** A target as moderators see it. */
export interface Subject {
  /** Opaque id for `POST /api/moderation/:key`. */
  key: string;
  kind: TargetKind;
  /** The game's name, the board's title, or the player's name. */
  title: string;
  game: { slug: string; name: string } | null;
  /** The player, the game's maker, or the entry's author. */
  player: Person | null;
  /** True for an example entry that came from the game. */
  example?: true;
  board?: ManifestBoard;
  day?: string;
  value?: number;
  entry?: Json;
  suggestion?: Suggestion;
  /** The id of a profile picture, for `picturePath()`. Absent once its owner deleted it. */
  picture?: string;
  hidden: boolean;
  /** True for an entry held back after several reports until a moderator decides. */
  held?: true;
  /** False when it can't be hidden, such as a first-party game. */
  hideable: boolean;
  /** True once it no longer exists. */
  gone: boolean;
}

export interface Report {
  reason: Reason;
  note: string;
  by: Person | null;
  at: number;
}

/** Open reports about one target. */
export interface ReportCase {
  subject: Subject;
  count: number;
  /** The newest few. */
  reports: Report[];
}

export interface HiddenItem {
  subject: Subject;
  at: number;
  by: Person | null;
}

/** `GET /api/moderation` */
export interface ModerationQueue {
  cases: ReportCase[];
  hidden: HiddenItem[];
}

/** `POST /api/moderation/:key` */
export interface ModerationAction {
  action: 'hide' | 'restore' | 'dismiss';
}

/** `POST /api/moderation/act` hides or restores something nobody reported. */
export interface DirectAction {
  target: Target;
  hidden: boolean;
}

/**
 * `GET /api/blocks`. `POST /api/blocks/:player` with `{ blocked }`, or
 * `POST /api/blocks` with a `BlockAuthor`.
 */
export interface Blocked extends Person {
  at: number;
  /** True while the player is an anonymous author. `id` then only serves to unblock them. */
  anonymous?: true;
}

/** `POST /api/blocks` blocks the author of an entry on a judged board. */
export interface BlockAuthor {
  target: Extract<Target, { kind: 'entry' }>;
}
