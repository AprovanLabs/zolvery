// What the publish feature offers to other features.
import type { ExtraCheck, ScanOptions } from 'zolvery/maker';
import type {
  Actor,
  BoardRestart,
  CheckReport,
  Draft,
  GameDetail,
  MakerGame,
  PreviewResult,
  Resource,
  SourceFiles,
} from 'zolvery/platform';
import type { Manifest } from 'zolvery/runtime';
import { serviceKey } from '../core/app';

export interface Published {
  game: string;
  slug: string;
  ownerId: string;
  number: number;
  version: string;
  manifest: Manifest;
  /** The version that was live before, if any. */
  previous: { version: string; manifest: Manifest } | null;
  /** The maker asked for leaderboards to start fresh. */
  reset: boolean;
  /** Single boards that started fresh because their scoring changed. */
  restarted: BoardRestart[];
}

/**
 * Callers authorize with `can()` themselves. Consumers list `publish` in
 * `after`, or look this up with `app.services.find` at request time.
 */
export interface Publishing {
  /** A maker's game by draft id or by slug. */
  game(idOrSlug: string): Promise<MakerGame | null>;
  games(ownerId: string): Promise<MakerGame[]>;
  draft(id: string): Promise<Draft | null>;
  /** Starts a draft for `actor`. Throws when they have no room for another. */
  create(actor: Actor, files: SourceFiles, name?: string): Promise<Draft>;
  /** Replaces a draft's files if it is still at `seq`. Returns the new seq, or null. */
  save(id: string, seq: number, files: SourceFiles): Promise<number | null>;
  /** Deletes a draft that was never published. */
  remove(id: string): Promise<void>;
  /** Builds a playable preview of any source for the owner of draft `id`. */
  preview(id: string, files: SourceFiles): Promise<PreviewResult>;
  /** The rules of a preview with a mini view, while they are kept. */
  previewRules(id: string, preview: string): Promise<{ rules: string; manifest: Manifest } | null>;
  /** Runs the publish checks on any source, such as a proposed AI edit. */
  check(ownerId: string, files: SourceFiles): Promise<CheckReport>;
  /** Adds a check every publish must pass. */
  addCheck(check: ExtraCheck): void;
  /** Called inside the transaction that makes a version live. */
  onPublish(listener: (p: Published) => Promise<void>): void;
  /** Hides or restores a maker's game. False when there is no such game. */
  setHidden(slug: string, hidden: boolean): Promise<boolean>;
  /** The game and release number behind a catalog version. */
  release(version: string): Promise<{ slug: string; number: number } | null>;
  /** Runs inside the transaction that deletes a published game. */
  onRetire(listener: (slug: string) => Promise<void>): void;
}

export const PUBLISHING = serviceKey<Publishing>('publishing');

/** One stored version of a maker's game. */
export interface StoredVersion {
  game: string;
  number: number;
  detail: GameDetail;
  approved: boolean;
}

/**
 * Which maker games are listed publicly, and which games of any kind moderators
 * keep out of the catalog. Without `gate()`, publishing lists a game at once.
 * Callers authorize with `can()` themselves.
 */
export interface Listings {
  /** When the maker game was listed (ms), or null while private or unknown. First-party games return null. */
  listedAt(slug: string): Promise<number | null>;
  /** `listedAt` of many games at once. Only listed ones are in the map. */
  listedAtAll(slugs: readonly string[]): Promise<Map<string, number>>;
  /** Runs inside the transaction that lists or unlists a maker game. */
  onChange(fn: (slug: string, listed: boolean) => Promise<void>): void;
  /**
   * Keeps new games private and lets only approved versions go live on listed
   * ones. Call during setup.
   */
  gate(): void;
  /** A stored version by draft id, or the live one. */
  version(game: string, number?: number): Promise<StoredVersion | null>;
  source(game: string, number: number): Promise<SourceFiles>;
  /** The number of a stored version equal to the draft, preferring the live one. */
  matching(game: string): Promise<number | null>;
  /**
   * Checks and scans the draft, or one stored version. A draft that passes is
   * stored as a new version, which goes live only while the game is private.
   */
  prepare(
    game: string,
    o: { seq?: unknown; number?: number; note?: string; reset?: boolean; scan: ScanOptions },
  ): Promise<{ report: CheckReport; version: StoredVersion | null }>;
  /** Builds a frame of one version, or of the draft, that carries the layout probe. */
  scanFrame(
    game: string,
    number?: number,
  ): Promise<{ frame: string; rules: string; manifest: Manifest }>;
  /**
   * Approves a version, makes it live, and lists the game. Listing a private
   * game starts its leaderboards fresh. Safe inside a transaction.
   */
  approve(game: string, number: number, reset?: boolean): Promise<void>;
  /** Makes a listed game private again. `revoke` withdraws approval of every version. */
  unlist(slug: string, revoke?: boolean): Promise<void>;
  /**
   * What `can()` needs to know about a game a moderator or the server unlisted,
   * or null for any other. Such a game is private and missing from `catalog.list()`.
   */
  withheld(slug: string): Promise<Resource | null>;
  /** Slugs of the games moderators unlisted, newest first, then those the server holds. */
  unlisted(): Promise<string[]>;
  /**
   * Takes a listed game of any kind out of the catalog, or puts it back. Its
   * listing, approvals, and results stay as they are. Needs `gate()`. Refuses
   * to put back a game the server holds for its player content, unless
   * screening guards it. Such a game is held again while screening doesn't.
   */
  setUnlisted(slug: string, on: boolean): Promise<void>;
  /**
   * Runs inside the transaction in which `setUnlisted` changes a game, or
   * after screening starts or stops guarding a game put back.
   */
  onUnlist(fn: (slug: string, on: boolean) => Promise<void>): void;
}

export const LISTINGS = serviceKey<Listings>('listings');
