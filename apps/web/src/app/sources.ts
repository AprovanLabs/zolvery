import type { ComponentType } from 'react';
import type { Actor, GameDetail } from 'zolvery/platform';
import type { MatchHost, MatchKind, MatchSeat, Settings } from 'zolvery/runtime';
import type { GameSlot, TableSetup } from './features';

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
    /** Labels a button that tries again, when the player can fix this. */
    readonly retry?: string,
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
  /** The kind of ranked match this mode leads to. */
  ranks?: MatchKind;
  offers(game: GameDetail, actor: Actor): boolean;
  open(game: GameDetail, request: OpenRequest): Promise<Opened>;
}

/**
 * A mode that shows its own content in place of a match, such as opening an
 * online table. Lobbies come after local play.
 */
export interface LobbySource extends Omit<HostSource, 'open'> {
  lobby: ComponentType<GameSlot & { setup: TableSetup }>;
}
