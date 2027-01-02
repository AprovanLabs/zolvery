import type { GameRatings } from 'zolvery/platform';
import { serviceKey } from '../core/app';
import type { Played } from './score';

/** Callers authorize with `can()` themselves. */
export interface Usage {
  /** Totals and reasons for one game, without names. */
  ratings(slug: string): Promise<GameRatings>;
  /** Works out the order again. Runs hourly by itself. */
  recompute(): Promise<void>;
  /**
   * Orders some first-party games by the same measure as the catalog, with
   * `prior` as their hand-set order. Scores stay here.
   */
  rank(slugs: readonly string[], prior: readonly string[]): string[];
  /** When a game joined the catalog, or 0 for games there from the start. */
  since(slug: string): Promise<number | null>;
  /** `since` of many games at once. Unknown games are left out. */
  sinceAll(slugs: readonly string[]): Promise<Map<string, number>>;
  /**
   * For each game, the games most often played by the same accounts, best
   * first. Only pairs at least `least` accounts share are included.
   */
  together(least: number, each: number): Promise<Map<string, string[]>>;
  /**
   * Days of play of public games from `from` through `to`, newest first, by accounts in
   * good standing. Holds player ids, so only totals of it may leave the server.
   */
  played(from: string, to: string): Promise<Played[]>;
}
export const USAGE = serviceKey<Usage>('usage');
