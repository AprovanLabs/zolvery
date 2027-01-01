import { type Seat, sportSounds } from 'zolvery';
import { MOUTH, sport } from './rink';

/** What a match sounds like to the player in seat `me`. */
export const rinkSounds = (me: Seat | null) =>
  sportSounds(sport, me, { net: MOUTH, move: 'gliding' });
