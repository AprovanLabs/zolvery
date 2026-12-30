import type { Actor, GameDetail } from 'zolvery/platform';
import type { MatchHost, MatchSeat, Settings } from 'zolvery/runtime';

export interface OpenRequest {
  /** The seats the player chose. A source may ignore them. */
  seats: MatchSeat[];
  settings: Settings;
  /** True when the player asked for a new match. Otherwise resume one if possible. */
  fresh: boolean;
  onError: (error: Error) => void;
}

export interface Opened {
  host: MatchHost;
  /** Frame of the version the match runs on, when it differs from the game's. */
  frame?: string;
  /** False when the player can't start another match. */
  again?: boolean;
}

/** Why no match can be opened, in words for the player. */
export class Unavailable extends Error {
  constructor(
    readonly title: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Another place to run matches on the game page, such as the server.
 * The first source offered is the default; local play stays available as practice.
 */
export interface HostSource {
  id: string;
  label: string;
  offers(game: GameDetail, actor: Actor): boolean;
  open(game: GameDetail, request: OpenRequest): Promise<Opened>;
}
