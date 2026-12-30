// What the publish feature offers to other features.
import type { ExtraCheck } from 'zolvery/maker';
import type { BoardRestart, CheckReport, Draft, MakerGame, SourceFiles } from 'zolvery/platform';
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
  game(idOrSlug: string): MakerGame | null;
  games(ownerId: string): MakerGame[];
  draft(id: string): Draft | null;
  /** Runs the publish checks on any source, such as a proposed AI edit. */
  check(ownerId: string, files: SourceFiles): Promise<CheckReport>;
  /** Adds a check every publish must pass. */
  addCheck(check: ExtraCheck): void;
  /** Called inside the transaction that makes a version live. */
  onPublish(listener: (p: Published) => void): void;
  /** Hides or restores a maker's game. False when there is no such game. */
  setHidden(slug: string, hidden: boolean): boolean;
  /** The game and release number behind a catalog version. */
  release(version: string): { slug: string; number: number } | null;
  /** Runs inside the transaction that deletes a published game. */
  onRetire(listener: (slug: string) => void): void;
}

export const PUBLISHING = serviceKey<Publishing>('publishing');
