import type {
  GamePopularity,
  GameRatings,
  PopularityDay,
  PopularityReport,
  Rating,
} from 'zolvery/platform';
import { serviceKey } from '../core/app';
import type { Played } from './score';

/** Some of the players who rated a game and who were asked to. */
export interface Raters {
  rated: string[];
  asked: string[];
}

/** A rating saved for a public game, without who gave it. */
export interface RatingEvent extends Rating {
  slug: string;
  /** Whether it replaced an earlier rating. */
  changed: boolean;
  at: number;
}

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
  /** How every public game and category is doing, as of the last `recompute`. Names no player. */
  popularity(): Promise<PopularityReport>;
  /**
   * At most `each` of the players behind each game's ratings and prompts in `popularity`.
   * Tells how many different players are behind several games, up to `each`. Holds player
   * ids, so only totals of it may leave the server.
   */
  raters(each: number): Promise<Map<string, Raters>>;
  /** One public game from `popularity`, or null. */
  popularityOf(slug: string): Promise<GamePopularity | null>;
  /** Daily totals for one game, oldest first, for up to `USAGE_DAYS` days. */
  history(slug: string, days?: number): Promise<PopularityDay[]>;
  /** Hears each new report. Returns a function that stops listening. */
  onPopularity(fn: (report: PopularityReport) => unknown): () => void;
  /** Hears each rating saved for a public game. */
  onRating(fn: (e: RatingEvent) => unknown): () => void;
}
export const USAGE = serviceKey<Usage>('usage');
