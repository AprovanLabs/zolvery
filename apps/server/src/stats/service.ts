import type { Actor, GameDetail } from 'zolvery/platform';
import { serviceKey } from '../core/app';

export interface Stats {
  /** Hears each start, resume, and finish a browser reports for play on its device. */
  onActivity(
    fn: (actor: Actor, game: GameDetail, kind: 'start' | 'resume' | 'finish') => Promise<void>,
  ): void;
}
export const STATS = serviceKey<Stats>('stats');
