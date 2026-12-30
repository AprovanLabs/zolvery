import type { GameRatings } from 'zolvery/platform';
import { serviceKey } from '../core/app';

/** Callers authorize with `can()` themselves. */
export interface Usage {
  /** Totals and reasons for one game, without names. */
  ratings(slug: string): GameRatings;
  /** Works out the order again. Runs hourly by itself. */
  recompute(): Promise<void>;
  /** When a game joined the catalog, or 0 for games there from the start. */
  since(slug: string): number | null;
}
export const USAGE = serviceKey<Usage>('usage');
