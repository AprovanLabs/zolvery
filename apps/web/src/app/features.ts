import type { ComponentType } from 'react';
import type {
  Actor,
  Draft,
  GameDetail,
  GameSummary,
  MakerGame,
  Person,
  Problem,
  Profile,
  SourceFiles,
  Standing,
  VoteEntry,
} from 'zolvery/platform';
import type { ManifestBoard, MatchHost, MatchKind, MatchSeat, Settings } from 'zolvery/runtime';
import type { IconName } from './icons';
import type { Route } from './router';
import type { HostSource, LobbySource } from './sources';

/** One way to play a game: a source, or local play with the id `local`. */
export interface Mode {
  id: string;
  label: string;
  /** The kind of ranked match this mode leads to. */
  ranks?: MatchKind;
}

/** The game page and the match on it. */
export interface GameSlot {
  game: GameDetail;
  /** Null while a match starts or when none could open. */
  host: MatchHost | null;
  /** The id of the current mode. */
  mode: string;
  /** Every mode offered to this player. */
  modes: Mode[];
  /** Switches to another mode, such as from the daily match to ordinary play. */
  setMode: (id: string) => void;
}

/** Who sits at a table and how the game is set up. */
export interface TableSetup {
  seats: MatchSeat[];
  settings: Settings;
}

/**
 * Places one feature can fill inside another's page. Embeds fill none of them.
 * A component that returns null takes no space.
 */
export interface Slots {
  /** Floats over every page, such as a notice that an update is ready. */
  'app.overlay': Record<string, never>;
  /** Right end of the top bar, such as sign-in or the player's avatar. */
  header: Record<string, never>;
  /** A `Section` on the home page, above the list of games. */
  'home.sections': { games: GameSummary[] };
  /** Below the list of games on the home page. */
  'home.footer': { games: GameSummary[] };
  /** A short status at the end of a game's row on the home page, such as "#9 today". */
  'home.game': { game: GameSummary };
  /** `BarButton`s for the game, such as Remix. On phones they sit in the side panel. */
  'game.actions': GameSlot;
  /** A strip above the game, such as the day's status. */
  'game.banner': GameSlot;
  /** Leaderboards at the top of the side panel. */
  'game.boards': GameSlot;
  /** A section of the game page's side panel, below the leaderboards. */
  'game.panel': GameSlot;
  /** Other ways to play, under the table's setup, such as opening an online table. */
  'game.setup': GameSlot & { setup: TableSetup };
  /** Shown under the result of a finished match. */
  'game.result': GameSlot & { host: MatchHost };
  /** Controls at the end of the About section of a game page. */
  'game.about': GameSlot;
  /** A small control on another player's leaderboard row or ballot entry. */
  'board.entry': {
    game: GameDetail;
    board: ManifestBoard;
    /** A day in the period shown, or undefined for the current one. */
    day?: string;
    entry: Standing | VoteEntry;
    /** Names the entry, such as "entry 2". */
    label: string;
    /** Reloads the board. */
    changed: () => void;
  };
  /** A small control beside another player at an online table. */
  'table.player': {
    player: Person;
    /** True when the viewer sits at the same table. */
    together: boolean;
    /** True while a match is in progress there. */
    playing: boolean;
    /** Reloads the table. */
    changed: () => void;
  };
  /**
   * A section of a player's profile page, such as recent results. One marked
   * `data-cover` replaces all the others.
   */
  'profile.section': {
    profile: Profile;
    /** Loads every section again, as after uncovering them. */
    reload: () => void;
  };
  /** Actions beside a player's name on their profile. */
  'profile.actions': { profile: Profile };
  /** Links on the account page, each an `<a className="acct-link">`. */
  'account.links': Record<string, never>;
  /** A line below the sign-in button. */
  'signin.footer': Record<string, never>;
  /** A section of the account page. */
  'account.section': Record<string, never>;
  /** A section of the moderation page. */
  'moderation.section': Record<string, never>;
  /** Below the code in the editor, for help that proposes changes. */
  'editor.assist': EditorHandle;
  /** A section of the editor's side panel. */
  'editor.panel': EditorHandle;
  /** Extra detail on a row of the maker's list of games. */
  'maker.game': { game: MakerGame };
  /** A control beside a row of the maker's list of games. */
  'maker.actions': { game: MakerGame };
}

/** What a slot may read and change in an open editor. */
export interface EditorHandle {
  draft: Draft;
  /** The files as they are now, including unsaved edits. */
  files: SourceFiles;
  /** The file being edited. */
  file: string;
  problems: Problem[];
  /** Replaces the draft's files. The maker can undo it. */
  apply(files: SourceFiles, label?: string): void;
  /** Saves pending edits and returns the draft's `seq`. */
  save(): Promise<number>;
}

export type SlotEntry<K extends keyof Slots> = {
  order?: number;
  component: ComponentType<Slots[K]>;
};

/** A top-level destination. Shown in the top bar, or along the bottom on phones. */
export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  order?: number;
  /** Hides the item from players who can't use it. */
  show?: (actor: Actor) => boolean;
}

/** Hears about one match on the game page, embeds included. */
export interface MatchWatch {
  /** The match opened. Returns a function called when it closes. */
  open?(host: MatchHost): (() => void) | undefined;
  /** The rules or the view failed. */
  fail?(from: 'rules' | 'view', error: Error, host: MatchHost | null): void;
}

/** The default export of `src/<feature>/index.tsx`. */
export interface Feature {
  routes?: Route[];
  slots?: { [K in keyof Slots]?: SlotEntry<K>[] };
  sources?: (HostSource | LobbySource)[];
  nav?: NavItem[];
  /** Called for each match a game page opens. `mode` is `local` for play on this device. */
  watch?: (game: GameDetail, mode: string) => MatchWatch | null;
}

export const defineFeature = (f: Feature) => f;
