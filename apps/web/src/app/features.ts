import type { ComponentType } from 'react';
import type {
  Actor,
  Draft,
  GameDetail,
  GameSummary,
  MakerGame,
  Problem,
  Profile,
  SourceFiles,
} from 'zolvery/platform';
import type { MatchHost, MatchKind, MatchSeat, Settings } from 'zolvery/runtime';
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
  /** A section of a player's profile page, such as recent results. */
  'profile.section': { profile: Profile };
  /** Below the code in the editor, for help that proposes changes. */
  'editor.assist': EditorHandle;
  /** A section of the editor's side panel. */
  'editor.panel': EditorHandle;
  /** Extra detail on a row of the maker's list of games. */
  'maker.game': { game: MakerGame };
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
  apply(files: SourceFiles): void;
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

/** The default export of `src/<feature>/index.tsx`. */
export interface Feature {
  routes?: Route[];
  slots?: { [K in keyof Slots]?: SlotEntry<K>[] };
  sources?: (HostSource | LobbySource)[];
  nav?: NavItem[];
}

export const defineFeature = (f: Feature) => f;
