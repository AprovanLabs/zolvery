import type { ComponentType, ReactNode } from 'react';
import type {
  Actor,
  AllowanceUsage,
  AnalyticsConsent,
  BackfillBatch,
  Draft,
  Entitlement,
  GameDetail,
  GameSummary,
  ListingInfo,
  MakerGame,
  Person,
  Problem,
  Profile,
  Session,
  SourceFiles,
  Standing,
  Table,
  TablePace,
  Upsell,
  VoiceReader,
  VoteEntry,
} from 'zolvery/platform';
import type {
  Group,
  LocalHost,
  Manifest,
  ManifestBoard,
  MatchConfig,
  MatchHost,
  MatchKind,
  MatchSeat,
  Rules,
  Settings,
  VoteManifest,
} from 'zolvery/runtime';
import type { IconName } from './icons';
import type { Alias, Route } from './router';
import type { WebOnly } from './shell';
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
  /** Null on the setup screen, while a match starts, or when none could open. */
  host: MatchHost | null;
  /** The id of the current mode, or `setup` on the setup screen. */
  mode: string;
  /** Every mode offered to this player. */
  modes: Mode[];
  /** Switches to another mode, such as from the daily match to ordinary play. */
  setMode: (id: string) => void;
}

/** A match on a game page or at a casual table, for another way of playing it. */
export interface MatchSlot extends GameSlot {
  /** The version the match runs on. */
  version: string;
  /** Starts another match, when the player may. */
  again?: () => void;
}

/** Who sits at a table and how the game is set up. */
export interface TableSetup {
  seats: MatchSeat[];
  settings: Settings;
  /** Who plays, in a game with a `group`. */
  group?: Group;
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
  /** A `Section` at the top of the home page, for what the player left under way. */
  'home.sections': { games: GameSummary[] };
  /** Links in the home page's footer. Anything but an `<a>` takes a line of its own. */
  'home.footer': { games: GameSummary[] };
  /** A short status on a game's row or featured card on the home page, such as "#9 today". */
  'home.game': { game: GameSummary };
  /** A `RowButton` beside a game's row or on its featured card on the home page. */
  'home.actions': { game: GameSummary };
  /**
   * A `BarButton` beside the player count on a game's setup screen, such as
   * Save offline. A game with no setup screen lists it in the top bar's More menu.
   */
  'setup.actions': GameSlot;
  /**
   * A `BarButton` moderators use on a game, such as Unlist. It sits beside
   * `setup.actions` on the setup screen and in the top bar's More menu
   * everywhere else on the game's page. Tables leave it out.
   */
  'game.staff': GameSlot;
  /** `ChipLinks` under a game's name on its setup screen. */
  'setup.tags': GameSlot;
  /** A `Section` or `ResumeList` at the top of a game's setup screen, for games waiting for the player. */
  'setup.waiting': GameSlot;
  /** A `Section` below the choices on a game's setup screen, such as past days. */
  'setup.more': GameSlot;
  /**
   * Another way to find people for this game, under the button that opens a
   * table on its setup screen. `pace` and `ranked` are what the player chose there.
   */
  'setup.lobby': { game: GameDetail; pace: TablePace; ranked: boolean };
  /** `BarButton`s for less common things to do with a game, such as Remix, under About. */
  'game.actions': GameSlot;
  /** A `Strip` above everything on a game's pages: setup, matches, and tables. */
  'game.notice': { game: GameDetail };
  /**
   * A `BarButton` for something occasional, such as Feedback, in the More menu
   * of every game page's top bar, tables included, while online. `version` is
   * the one on screen.
   */
  'game.bar': { game: GameDetail; version: string };
  /**
   * One `BarButton` beside Share while online, folded with it on phones. The
   * top bar shows its icon alone, so the icon must be a familiar one.
   */
  'game.tools': { game: GameDetail };
  /** Takes the place of Share for a private game. `table` is set at an online table. */
  'game.share': { game: GameDetail; table?: string; primary?: boolean };
  /** A `BarButton` for another way to play the match. It stays in the top bar as an icon on phones too. */
  'match.bar': MatchSlot;
  /**
   * A strip of fixed height under the match, kept through restarts. It follows
   * the stage directly. Casual tables fill it and `match.bar` for seated players.
   */
  'match.dock': MatchSlot;
  /**
   * Rows, such as a `SwitchRow` or `ModeBar`, for choices the player makes for every game.
   * They sit among the choices on the setup screen and under Preferences in a
   * match's details dialog. Casual tables show them too, in the lobby with
   * `mode` `setup`.
   */
  'game.preferences': GameSlot;
  /**
   * Rows for choices about how games look on this device. They join
   * Preferences in the details of every game page and table, offline too.
   */
  'game.display': Record<string, never>;
  /** A `Strip` above the game, such as the day's status. */
  'game.banner': GameSlot;
  /** Leaderboards in a game's Scores dialog. */
  'game.boards': GameSlot;
  /** Shown under the result of a finished match. */
  'game.result': GameSlot & { host: MatchHost };
  /** Shown under the result of a finished match in the editor's preview. */
  'preview.result': {
    manifest: Manifest;
    host: LocalHost;
    rules: Rules;
    /** Entries dealt into the match ahead of its examples. */
    dealt?: MatchConfig['dealt'];
    /** Starts another match that deals this entry. */
    play: (entry: NonNullable<MatchConfig['dealt']>[number]) => void;
  };
  /** The mini view of a draft in the editor. `path` is where the server plays it. */
  'preview.mini': { path: string; name: string };
  /** Somewhere else to play, last under the result on a game page. Tables leave it out. */
  'game.next': GameSlot;
  /** A `Section` at the end of a game's details dialog, such as similar games. */
  'game.more': GameSlot;
  /** More `Detail`s in the About section of a game page. */
  'game.about': GameSlot;
  /** A small control on a leaderboard row or ballot entry, usually another player's. */
  'board.entry': {
    game: GameDetail;
    board: ManifestBoard;
    /** A day in the period shown, or undefined for the current one. */
    day?: string;
    entry: Standing | VoteEntry;
    /** The link to this entry of a judged board when it is the viewer's own. */
    own?: string;
    /** Names the entry, such as "entry 2". */
    label: string;
    /** Reloads the board. */
    changed: () => void;
    /** Hides the entry for everyone, offered to moderators. The board offers to undo it. */
    hide?: () => void;
  };
  /** A small control that shares one entry of a judged board. `own` marks the viewer's. */
  'board.share': {
    game: GameDetail;
    board: VoteManifest;
    link: string;
    own?: boolean;
    /** True once its results are out. */
    over?: boolean;
    /** Names the entry, such as "Ada's entry". */
    label?: string;
    /** Shows only an icon, for a row among many. */
    compact?: boolean;
  };
  /** The best past entries of a judged board, after the player's turn. */
  'board.showcase': { game: GameDetail; board: VoteManifest; inline: boolean };
  /** A small control beside another player at an online table. */
  'table.player': {
    player: Person;
    /** True when the viewer sits at the same table. */
    together: boolean;
    /** True while a match is in progress there. */
    playing: boolean;
    /** Reloads the table. */
    changed: () => void;
    /** Takes this guest off the table, offered to its host. */
    remove?: () => Promise<unknown>;
  };
  /**
   * Shown under the game to a player seated at a table while a match is played.
   * One marked `data-keep` stands under the row kept for controls. Hiding it until
   * it is due keeps its room ahead, so the game keeps its size.
   * `sent` says the player sent an invitation to this table.
   */
  'table.below': { table: Table; sent?: boolean };
  /**
   * A short offer to a player seated at a table, in its lobby and under a result.
   * A lobby has two places for it: `late: false` among its parts for an offer due
   * as it opens, and `late: true` in the bar at its foot for one that comes due later.
   */
  'table.offer': { table: Table; sent: boolean; late?: boolean };
  /** A `Section` on the page of a player's tables, also while they have none. */
  'tables.more': { games: GameSummary[] };
  /** Offers notifications to someone waiting for what `ask` names. */
  'alerts.offer': { ask: string };
  /** Shown under the list of a player's invitations and tables. */
  'tables.beside': Record<string, never>;
  /** A control among a table's settings, for a player seated there. */
  'table.settings': { table: Table };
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
  /** Choices at the top of the options for another player, above reporting and blocking. */
  'player.options': {
    player: Person;
    /** Shows one choice. */
    choice: (c: PlayerChoice) => ReactNode;
  };
  /** A sentence on what else blocking this player does, said before confirming. */
  'player.blocking': { player: Person };
  /**
   * Offers the plan that gives more of `action`, in words that follow the plan
   * settings, with a way to get it where purchasing is allowed. Shows `otherwise`
   * while billing is off or nothing more is to be had.
   */
  upgrade: {
    action: Entitlement;
    /**
     * `line` is an inline note, and `after` one that follows a refusal. `card` is a quiet row of its own. `dialog` and `page`
     * stand in for what is closed. `meter` shows what is left of an allowance.
     */
    as?: 'line' | 'after' | 'card' | 'dialog' | 'page' | 'meter';
    /** An offer the player didn't run into, which plan settings can keep quiet. */
    optional?: boolean | Upsell;
    /** Replaces the words drawn from the settings. */
    note?: string;
    /** Closes a `dialog`. */
    onClose?: () => void;
    /** For `meter`, the use to show, and the most left at which it shows. */
    usage?: AllowanceUsage;
    within?: number;
    otherwise?: ReactNode;
  };
  /**
   * A small link beside something a plan gives, such as a balance. It offers a
   * higher plan that includes `action` when the player can buy one now, and
   * otherwise leads to where they manage their plan. Empty without a plan to manage.
   */
  'plan.link': { action: Entitlement };
  /**
   * Choices above the links on the account page, each an `.options` list.
   * `alone` asks for a `Section` around them, where no section holds them.
   */
  'account.choices': { alone: boolean };
  /** Links on the account page, each a `RowLink`. */
  'account.links': Record<string, never>;
  /** Links below the sign-in button. */
  'signin.footer': Record<string, never>;
  /** A sentence in the confirmation before an account is deleted. */
  'account.delete': Record<string, never>;
  /** A heading and text on the privacy page, before what stays on the device. */
  'privacy.section': {
    /** True when the reader should see how paid plans handle data. */
    plans: boolean;
    /** True when the sign-in service keeps the email of an account deleted without its owner. */
    emailStays: boolean;
    /** True while players can keep friends lists. */
    friends?: boolean;
    /** Who reads spoken commands, while voice control is offered. */
    voice?: VoiceReader;
    voiceTotals?: boolean;
    /** True while players can also move around the app by voice. */
    voiceNavigation?: boolean;
    voiceNavigationOnWeb?: boolean;
    /** True while players can look for others to play with. */
    matchmaking?: boolean;
    /** True while that feature is offered on the website alone. */
    friendsOnWeb?: boolean;
    matchmakingOnWeb?: boolean;
    /** How visitors come to take part in website analytics, while it is offered. */
    analytics?: AnalyticsConsent;
    /** True while the server sends totals of its work to PostHog. */
    telemetry?: boolean;
    /** True when browsers taking part in website analytics send such totals too. */
    webTelemetry?: boolean;
    /** True while the server sends PostHog totals of how games are played. */
    insights?: boolean;
    /** True when those totals tell platforms apart, or paid plans. */
    insightsPlatforms?: boolean;
    insightsPlans?: boolean;
  };
  /** Controls at the top of the Profile section on the account page. */
  'account.profile': Record<string, never>;
  /** A section of the account page. */
  'account.section': Record<string, never>;
  /** Another way to add upcoming content on that page. `changed` reloads the days listed. */
  'content.add': { game: GameDetail; changed: () => void };
  /** A `Section` on the page where a game's author supplies daily content. */
  'content.more': { game: GameDetail };
  /** The days one batch of generated past days made, with ways to review them. */
  'content.batch': { batch: BackfillBatch; changed: () => void };
  /** A section beside a submitted game, for reviewers. */
  'review.panel': {
    game: GameDetail;
    /** The game's catalog listing. */
    listing?: ListingInfo;
    /** True while approving the game would confirm `listing.proposed`. */
    approving: boolean;
    changed: (listing: ListingInfo) => void;
  };
  /** A section on the page where a maker submits a game for review. */
  'review.submit': { draft: Draft };
  /** Above a maker's list of games, for another way to start one. */
  'maker.start': Record<string, never>;
  /** The pane beside the preview in the editor, for help that proposes changes. */
  'editor.assist': EditorHandle;
  /** A small control on a suggestion from AI help. */
  'assist.suggestion': {
    /** The id of the `AssistJob`. */
    job: string;
    /** Drops the suggestion once it is reported. */
    reported: () => void;
  };
  /** A section of the editor's Publish panel. */
  'editor.publish': EditorHandle;
  /** A section of the editor's side panel. */
  'editor.panel': EditorHandle;
  /** More detail among a game's stats, for its maker. */
  'stats.more': { id: string };
  /** Extra detail on a row of the maker's list of games. */
  'maker.game': { game: MakerGame };
  /** A control beside a row of the maker's list of games. */
  'maker.actions': { game: MakerGame };
}

/** One choice among the options for a player. */
export interface PlayerChoice {
  icon: IconName;
  label: string;
  hint: string;
  run: () => Promise<unknown>;
  /** Asks first. */
  confirm?: { title: string; text: string; action: string };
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
  /** Reads the draft's state from the server again. */
  refresh?(): Promise<void>;
  /** Takes in a change the server made to the draft. With `label`, the maker can undo it. */
  adopt?(label?: string): Promise<void>;
  /**
   * Shows another build in place of the draft's, fetched from the API `path`.
   * Null shows the draft again.
   */
  preview?(other: OtherBuild | null): void;
  /** Brings the preview into view on a narrow screen. */
  showPreview?(): void;
}

/** A build the editor shows in place of the draft's. */
export interface OtherBuild {
  path: string;
  label: string;
  /** Choices offered beside it on a narrow screen, where the pane that asked is out of view. */
  actions?: { label: string; primary?: boolean; run: () => void }[];
}

export type SlotEntry<K extends keyof Slots> = {
  order?: number;
  component: ComponentType<Slots[K]>;
  /** What phone apps leave out, or keep only for moderators. */
  webOnly?: WebOnly;
};

/** A top-level destination. Shown in the top bar, or along the bottom on phones. */
export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  order?: number;
  /** Hides the item from players who can't use it. */
  show?: (actor: Actor) => boolean;
  /** A destination phone apps leave out, or keep only for moderators. */
  webOnly?: WebOnly;
}

/** The parts of the moderation page. Each has an address under `/moderation`. */
export type ModerationArea =
  'reports' | 'reviews' | 'entries' | 'puzzles' | 'feedback' | 'catalog' | 'settings';

/** A section moderators find in one area of the moderation page. */
export interface ModerationPart {
  area: ModerationArea;
  order?: number;
  component: ComponentType;
  /** How many things in it wait for a moderator. The area shows the total. */
  waiting?: () => Promise<number>;
}

/** Hears about one match on the game page, embeds included. */
export interface MatchWatch {
  /** Opening the match began, after any wait while a newcomer reads the rules. */
  begin?(): void;
  /** The match opened. Returns a function called when it closes. */
  open?(host: MatchHost): (() => void) | undefined;
  /** The rules or the view failed. */
  fail?(from: 'rules' | 'view', error: Error, host: MatchHost | null): void;
}

/** The default export of `src/<feature>/index.tsx`. */
export interface Feature {
  /**
   * True for a feature phone apps leave out, such as making games. Its
   * `moderation` parts, and routes and slots marked `'staff'`, still reach moderators.
   */
  webOnly?: boolean;
  routes?: Route[];
  /** Short or former addresses of this feature's pages. */
  alias?: Alias;
  slots?: { [K in keyof Slots]?: SlotEntry<K>[] };
  sources?: (HostSource | LobbySource)[];
  nav?: NavItem[];
  moderation?: ModerationPart[];
  /** Whether this feature fills `editor.assist` and `maker.start` for the actor now. */
  assists?: (actor: Actor) => Promise<boolean>;
  /** Offers a way to make games to a player who can't yet, or shows `otherwise`. */
  locked?: ComponentType<{ otherwise: ReactNode }>;
  /** Hears each session as it arrives, before pages draw with it. */
  session?: (s: Session) => void;
  /** Games outside the catalog that this player's home page offers, such as private ones. */
  unlisted?: (player: string) => Promise<GameSummary[]>;
  /**
   * Called for each match a game page opens. `mode` is `local` for play on this device.
   * `actor` is given for matches on the game page itself. `seated` is given for those at an
   * online table: who sits there and how the table stood when the match opened.
   */
  watch?: (
    game: GameDetail,
    mode: string,
    actor?: Actor,
    seated?: { actor: Actor; table: Table },
  ) => MatchWatch | null;
  /**
   * Asked before a game page opens a match on this device while online. Null lets it
   * open at once. A promise that rejects with `Unavailable` keeps it closed.
   */
  admit?: (game: GameDetail, actor: Actor, day: string) => Promise<void> | null;
}

export const defineFeature = (f: Feature) => f;
