import { serviceKey } from '../core/app';

export interface Matchmaking {
  /** Whether anyone can look for players. */
  offered(): boolean;
}
export const MATCHMAKING = serviceKey<Matchmaking>('matchmaking');
