// Series of playable entries, such as a game's past daily games.
import type { Json, Result } from '../api';
import { counts } from '../runtime/manifest';
import type { Manifest } from '../runtime/protocol';
import type { Actor } from './can';
import type { MatchStatus } from './matches';

/** Names one entry of one series of a game. */
export interface EntryRef {
  game: string;
  series: string;
  /** Unique within the series. On the calendar it is a day, `YYYY-MM-DD`. */
  key: string;
}

/** The id of every game's calendar of daily matches. */
export const CALENDAR = 'daily';

/** The calendar entry for `day`. */
export const dayRef = (game: string, day: string): EntryRef => ({
  game,
  series: CALENDAR,
  key: day,
});

/** What describes an entry beside its key. */
export interface EntryInfo {
  /** A short name its author gave it. */
  title?: string;
  /** Present when the entry was added after its day had passed, so it was never live. */
  backfill?: true;
}

/** What one viewer may do with an entry and has done with it. */
export interface EntryProgress extends EntryInfo {
  /** Present when the series keeps this entry from the viewer. */
  locked?: true;
  /** The viewer's finished match while the entry was live. */
  played?: { result: Result | null };
  /** The viewer's latest replay of it. */
  replay?: { status: MatchStatus; result: Result | null };
}

export interface SeriesEntry extends EntryProgress {
  key: string;
}

/** One page of a series, in the order its kind lists it. */
export interface SeriesPage {
  entries: SeriesEntry[];
  /** Ask with this cursor for the next page. Null after the last. */
  next: string | null;
  /** A short sentence on which entries are open to the viewer, when some aren't. */
  note?: string;
  /** The key of the viewer's latest unfinished replay, when there is one. */
  unfinished?: string;
}

export interface StartReplay {
  /** Starts over. Otherwise the entry's latest replay reopens, finished or not. */
  fresh?: boolean;
}

// The calendar

/** Decides which past days a player may play. */
export interface ArchivePolicy {
  /** How many of the latest days everyone may play. Null opens every day. */
  freeDays: number | null;
  /** Whether this player may play every day of the game, however old. */
  full?: (actor: Actor, game: string) => boolean;
}

/** While Zolvery's traffic is private, the whole archive is open to everyone. */
export const ARCHIVE_POLICY: ArchivePolicy = { freeDays: null };

/**
 * Whether a game's past daily matches can be played again. One person must be
 * able to play them, and they must be more than an entry for others to vote on.
 */
export function hasArchive(m: Pick<Manifest, 'daily' | 'seats' | 'hasBot' | 'boards'>): boolean {
  if (!m.daily || (m.seats.min > 1 && !m.hasBot)) return false;
  const boards = m.boards.filter((b) => counts(b, 'daily'));
  return !boards.length || boards.some((b) => b.kind !== 'votes');
}

/** One past day of a daily game. */
export interface ArchivedDay extends EntryProgress {
  day: string;
}

/**
 * `GET /api/games/:slug/archive?before=YYYY-MM-DD&limit=n`. The calendar's
 * page, newest first. `POST .../archive/:day` with a `StartReplay` answers a `LiveMatch`.
 */
export interface Archive extends Pick<SeriesPage, 'note' | 'unfinished'> {
  days: ArchivedDay[];
  /** Ask with this `before` for older days. Null after the oldest. */
  before: string | null;
}

// Backfill: adding entries after the fact.

export type BackfillSource = 'builtin' | 'upload' | 'generate';

/** How much one source may still add. */
export interface BackfillRoom {
  /** Entries one request may add now. */
  batch: number;
  /** Entries added so far, and the most there may ever be. */
  used: number;
  most: number;
}

export type BackfillBatchStatus = 'running' | 'done' | 'stopped';

/** Entries being made in the background. Money is in US dollars. */
export interface BackfillBatch {
  id: number;
  count: number;
  made: number;
  ceiling: number;
  spent: number;
  status: BackfillBatchStatus;
  /** Why it stopped, or why its last try failed. */
  error: string | null;
  /** Entries waiting for approval. */
  held: number;
  /** True while a pause follows a failure of the model service. */
  resting?: true;
}

/** `GET /api/games/:slug/backfill`, for the game's author. */
export interface BackfillStatus {
  /** The oldest entry offered, or null when there is none. */
  first: string | null;
  /** The newest entry an upload would fill, or null when there is none. */
  next: string | null;
  builtin?: BackfillRoom;
  upload?: BackfillRoom & { chars: number; title: number };
  /** Present when this actor may also replace entries nobody played. */
  replace?: true;
  generate?: BackfillRoom & {
    /** The most a new batch may spend. */
    ceiling: number;
    /** Spent on this game and the most it may ever spend. */
    spent: number;
    budget: number;
    /** What is left of the budget all games share. */
    left: number;
    approval: boolean;
  };
  /** Latest first. */
  batches: BackfillBatch[];
  /** Uploaded entries, newest first. */
  entries: BackfilledEntry[];
}

export interface BackfilledEntry extends EntryInfo {
  key: string;
  content: Json;
  held?: true;
}

/**
 * `POST /api/games/:slug/backfill`. Without `confirm` it only answers which
 * entries it would fill.
 */
export interface BackfillRequest {
  source: BackfillSource;
  /** Entries to add. Uploads count their `entries`. */
  count?: number;
  /** Content to upload, for the newest entry first. */
  entries?: { content: Json; title?: string }[];
  /** Also fills offered entries nobody played, where allowed. */
  replace?: boolean;
  /** Most dollars a generated batch may spend. */
  ceiling?: number;
  confirm?: boolean;
  /** The keys a preview answered. The request fails if they have changed. */
  expect?: string[];
}

export interface BackfillResult {
  /** Newest first. */
  keys: string[];
  /** False for a preview. */
  done: boolean;
  /** Present when the entries wait for review or approval. */
  held?: true;
  batch?: BackfillBatch;
}
