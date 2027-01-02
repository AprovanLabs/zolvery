import type { ComponentType, ReactNode } from 'react';
import type { Actor, Entitlement, GameDetail } from 'zolvery/platform';
import type { Group, MatchHost, MatchKind, MatchSeat, Settings } from 'zolvery/runtime';
import type { GameSlot, TableSetup } from './features';

export interface OpenRequest {
  /** The seats the player chose. A source may ignore them. */
  seats: MatchSeat[];
  settings: Settings;
  /** Who plays, in a game with a `group`. */
  group?: Group;
  /** True when the player asked for a new match. Otherwise resume one if possible. */
  fresh: boolean;
  /** The query of the address that opened the match. */
  query: URLSearchParams;
  onError: (error: Error) => void;
}

export interface Opened {
  host: MatchHost;
  /** Frame of the version the match runs on, when it differs from the game's. */
  frame?: string;
  /** The version the match runs on, when it may differ from the game's. */
  version?: string;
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
    /** What a plan gives that would open it, offered through the `upgrade` slot. */
    readonly upgrade?: Entitlement,
  ) {
    super(message);
  }
}

/** Why no more games start today. `upgrade` is what a plan would give more of. */
export const usedUp = (why: string, upgrade?: Entitlement) =>
  new Unavailable("That's all for today", why, undefined, upgrade);

interface Source {
  id: string;
  label: string;
  /** The kind of ranked match this mode leads to. */
  ranks?: MatchKind;
  offers(game: GameDetail, actor: Actor): boolean;
  /** Whether the game has this mode for anyone, so the setup screen can mention it to guests. */
  exists?(game: GameDetail): boolean;
}

/**
 * What opening a match would do. `begun` means the player already has a match
 * of the game here, and `closed` that none can open now.
 */
export type Ahead = 'new' | 'begun' | 'closed';

/** What a source's own card on the setup screen receives. */
export interface EntryProps {
  game: GameDetail;
  /** Whether this player may open the mode now. */
  offered: boolean;
  /** Whether the card should hold the screen's one primary action. */
  primary: boolean;
  /** Tells the screen whether the card has a match to start. */
  lead(on: boolean): void;
  /** Opens the mode. `fresh` starts a new match. */
  open(fresh?: boolean): void;
}

/** A match the player left unfinished. */
export interface Unfinished {
  setup: TableSetup;
  /** When the last move was made. */
  at: number;
  /** Ends this match without a result. */
  discard(): Promise<void>;
}

/**
 * Another place to run matches on the game page, such as the server.
 * On the setup screen, sources without a card share one form with local play,
 * and a switch chooses whether the match counts. The first one offered is the default.
 */
export interface HostSource extends Source {
  /** Draws the mode as a card above the form. Its matches fix their own seats and settings. */
  card?: ComponentType<EntryProps>;
  /**
   * For a mode opened only by links, such as those in the `setup.more` slot:
   * the page that lists them. The back arrow and a button beside the result lead there.
   * Without `exists`, such a mode adds no setup screen to a game that has none.
   * `steps` returns through history.
   */
  linked?: (
    game: GameDetail,
    query: URLSearchParams,
  ) => { to: string; label: string; more: string; steps?: number };
  unfinished?(game: GameDetail): Promise<Unfinished | null>;
  /**
   * Says what `open` would do without starting a match. Asked before a newcomer
   * reads the rules, while no match or clock may run. Without it, `open` starts a new match.
   */
  ahead?(game: GameDetail, request: Pick<OpenRequest, 'fresh' | 'query'>): Promise<Ahead>;
  /**
   * Downloads what `open` will need, without starting a match or recording
   * anything. Failures are left for `open` to report.
   */
  prepare?(game: GameDetail): void;
  open(game: GameDetail, request: OpenRequest): Promise<Opened>;
}

export interface LobbyProps extends GameSlot {
  setup: TableSetup;
  /** Rows for the settings the game declares. */
  settings: ReactNode;
  /** Whether the lobby should hold the screen's one primary action. */
  primary: boolean;
}

/** A way to play with other people, offered beside local play on the setup screen. */
export interface LobbySource extends Source {
  lobby: ComponentType<LobbyProps>;
}
