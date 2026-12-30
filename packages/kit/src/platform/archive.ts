// Past daily games, and the one rule for who may play them.
import type { Result } from '../api';
import { daysBetween } from '../runtime/day';
import { counts } from '../runtime/manifest';
import type { Manifest } from '../runtime/protocol';
import type { Actor } from './can';
import type { MatchStatus } from './matches';

/** Decides which past days a player may play. */
export interface ArchivePolicy {
  /** How many of the latest days everyone may play. Null opens every day. */
  freeDays: number | null;
  /** Whether this player may play every day of the game, however old. */
  full?: (actor: Actor, game: string) => boolean;
}

/** While Zolvery's traffic is private, the whole archive is open to everyone. */
export const ARCHIVE_POLICY: ArchivePolicy = { freeDays: null };

/** The latest days open to this player, or null when all are. */
export function archiveReach(policy: ArchivePolicy, actor: Actor, game: string): number | null {
  if (policy.freeDays === null || policy.full?.(actor, game)) return null;
  return Math.max(0, policy.freeDays);
}

/** Whether a player with this reach may play `day`. Yesterday is one day back. */
export const inReach = (reach: number | null, day: string, today: string) =>
  reach === null || daysBetween(day, today) <= reach;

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
export interface ArchivedDay {
  day: string;
  /** Present when the access policy keeps this day from the viewer. */
  locked?: true;
  /** The viewer's finished match on the day itself. */
  played?: { result: Result | null };
  /** The viewer's latest replay of it. */
  replay?: { status: MatchStatus; result: Result | null };
}

/**
 * `GET /api/games/:slug/archive?before=YYYY-MM-DD&limit=n`. Newest first.
 * `POST .../archive/:day` with a `StartReplay` answers a `LiveMatch`.
 */
export interface Archive {
  days: ArchivedDay[];
  /** Ask with this `before` for older days. Null after the oldest. */
  before: string | null;
  /** How many of the latest days the viewer may play, or null for all. */
  reach: number | null;
  /** The day of the viewer's latest unfinished replay, when there is one. */
  unfinished?: string;
}

export interface StartReplay {
  /** Starts over. Otherwise the day's latest replay reopens, finished or not. */
  fresh?: boolean;
}
