import type { Actor, GameDetail, PlayCount } from 'zolvery/platform';
import { serviceKey } from '../core/app';

export interface Stats {
  /** Hears each start, resume, and finish a browser reports for play on its device. */
  onActivity(
    fn: (actor: Actor, game: GameDetail, kind: 'start' | 'resume' | 'finish') => Promise<void>,
  ): void;
  /**
   * Plays and finishes of each game since `since`. Practice on devices is
   * counted for maker games only. Games without any are left out.
   */
  counts(slugs: readonly string[], since: number): Promise<Map<string, PlayCount>>;
  /** The same for one game on each day from `day` on. */
  daily(slug: string, day: string): Promise<Map<string, PlayCount>>;
}
export const STATS = serviceKey<Stats>('stats');
