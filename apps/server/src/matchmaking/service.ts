import type { FlagClient } from 'zolvery/platform';
import { serviceKey } from '../core/app';

export interface Matchmaking {
  /** Whether anyone can look for players. */
  offered(): boolean;
  /** Whether that is offered to the public on the website alone, as `reader` sees it. */
  webOnly(reader?: FlagClient): boolean;
}
export const MATCHMAKING = serviceKey<Matchmaking>('matchmaking');
