import { serviceKey } from '../core/app';

export interface Matchmaking {
  /** Whether anyone can look for players. */
  offered(): boolean;
  /** Whether that is offered on the website alone. */
  webOnly(): boolean;
}
export const MATCHMAKING = serviceKey<Matchmaking>('matchmaking');
