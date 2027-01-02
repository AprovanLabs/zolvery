/**
 * The contract a game is written against. Everything a game declares lives here.
 * Read-only data such as a word list is an ordinary import of a `.json` or
 * `.txt` file in the game's folder. Bulky data can stay outside the bundle and
 * load when needed: see `GameDef.data`.
 */

import type { RunStart } from './realtime/tape';
import type { Accent } from './ui/pieces';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A seat index, starting at 0. */
export type Seat = number;

export type Strength = 'easy' | 'medium' | 'hard';

/** The match's only source of chance. The same seed always gives the same values. */
export interface Random {
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [min, max], both included. */
  int(min: number, max: number): number;
  /** An integer in [1, sides]. Defaults to six sides. */
  die(sides?: number): number;
  pick<T>(items: readonly T[]): T;
  /** A shuffled copy. */
  shuffle<T>(items: readonly T[]): T[];
}

// Settings

/**
 * A choice players make before a game. `description` is one short sentence
 * shown under the label, for a setting newcomers may not know.
 */
export type Setting = { label: string; description?: string } & (
  | { type: 'choice'; options: { value: string; label: string }[]; default: string }
  | { type: 'number'; min: number; max: number; default: number }
  | { type: 'toggle'; default: boolean }
);

export type SettingValue = string | number | boolean;
export type Settings = Record<string, SettingValue>;

// Groups

/** Who keeps score in a group: each player, each team, or everyone together. */
export type Scoring = 'players' | 'teams' | 'together';

export interface GroupPlayer {
  /** Stays the same for this player through the match, and is never reused. */
  id: number;
  name: string;
}

/** The people playing together around one device. */
export interface Group {
  scoring: Scoring;
  /**
   * In the order they sit. Empty when playing together in an `open` group, and
   * when teams play without naming their players. Read turns from `partyRoster`.
   */
  players: GroupPlayer[];
  /** Team names. Empty unless `scoring` is `teams`. */
  teams: string[];
  /** The team of each player, for `teamOf` and `teamSeats`. Empty without teams. */
  split: number[];
}

/** A group as chosen. Whatever is left out takes its default. A whole `Group` fits. */
export interface GroupChoice {
  scoring?: Scoring;
  /**
   * How many, or each player. Blank names get defaults. Teams list no players
   * unless given some, and an empty list drops them. During a match, keep
   * a player's `id` to keep that player, and leave it out for a newcomer.
   */
  players?: number | readonly (string | { id?: number; name?: string })[];
  /** How many teams. */
  teams?: number | readonly string[];
  /** The team of each player. */
  split?: readonly number[];
}

/** What changed in a group during a match. */
export interface GroupChange {
  before: Group;
  /** The group from now on. `ctx.group` is the same. */
  group: Group;
  /** The settings before the change. `ctx.settings` holds the new ones. */
  was: Settings;
}

/**
 * Makes a game one for people in the same room sharing one device. The
 * platform asks who is playing before the match and shows this many players
 * wherever the game is listed. The game has one seat and no `daily`,
 * `boards`, `realtime`, or `teams` of its own.
 */
export interface GroupDef<S = any, C = any> {
  /** Fewest and most people, from 2 to 16. */
  players: [min: number, max: number];
  /** How many are offered at first. Defaults to 4. */
  start?: number;
  /** Ways to keep score, the first offered first. Defaults to `['players']`. */
  scoring?: readonly Scoring[];
  /**
   * How many teams: a count, a range, or one name per team. Defaults to 2 to
   * 4. Teams may play without naming their players. Named teams have at
   * least two players each.
   */
  teams?: number | [min: number, max: number] | readonly string[];
  /** Keeps no list of players when everyone plays together, so anyone may take a turn. */
  open?: boolean;
  /** Ids of settings players may change during a match. Needs `change`. */
  anytime?: readonly string[];
  /** Why the group can't change now, such as "Finish this turn first". */
  hold?: (state: S) => string | null | undefined | false;
  /**
   * Lets players join, leave, rename themselves, and switch teams during a
   * match. Scoring and the number of teams stay. Without it nothing changes.
   */
  change?: (state: S, change: GroupChange, ctx: MoveContext<C>) => S | void;
}

// Moves and results

/** A move as plain data: its name and one optional argument. */
export type Move<N extends string = string, A = any> = [name: N] | [name: N, args: A];

/** How a match ended that every seat played together. `done` is for games with nothing to win. */
export type CoopOutcome = 'won' | 'lost' | 'done';

export interface Result {
  /**
   * Seats that won. Empty or several winners is a draw, unless they are one
   * team in a game with `teams` or the result is `coop`.
   */
  winners: Seat[];
  /** A short line shown under the game, such as "Solved in 4". */
  label?: string;
  /**
   * Present when every seat played together. `winners` then holds every seat
   * for `won` and none otherwise. Build it with `coopResult()`. In a `coop`
   * game the platform fills it in from `winners`.
   */
  coop?: CoopOutcome;
  /**
   * The seat that gave up, which ends the match early. Only the platform sets
   * this. The other seats are the winners, or nobody in a `coop` game, and
   * `state` is where play stopped.
   */
  forfeit?: Seat;
}

/** What every rule function may read. */
export interface Context<C = any> {
  seats: number;
  settings: Settings;
  /** Platform day the match started on, `YYYY-MM-DD`. */
  day: string;
  /** Whether this is the day's shared match. False in practice. */
  daily: boolean;
  /**
   * The content of a daily match. A practice match of a game that is only
   * daily gets content too. In a game with `data`, every match gets the data
   * it loaded. Null in other ordinary matches.
   */
  content: C;
  /** Who is playing, in a game with a `group`. */
  group?: Group;
}

export interface SetupContext<C = any> extends Context<C> {
  random: Random;
}

/** What `setup` reads. Keep in state whatever later moves need of it. */
export interface StartContext<C = any> extends SetupContext<C> {
  /**
   * Chance of this player's own. `random` is the same for everyone in a daily
   * match, and `personal` differs, as for dealing each player a secret word.
   */
  personal: Random;
  /**
   * Entries other players made, dealt into this match by a board's `deal`.
   * Examples fill the gaps. Empty in games without `deal`.
   */
  dealt: Dealt[];
  /**
   * True when someone opened a shared entry to try it. `dealt` then holds
   * only that entry. End the match once it is played, without asking for a
   * new entry. `content` may differ from when the entry was made, so read
   * what it needs from its secret.
   */
  challenge: boolean;
  /**
   * True when this player already has an entry in the current period of the
   * board with `deal`, as on a later day of a weekly round. The first entry
   * stands, so let them play what was dealt and end without asking for another.
   */
  entered: boolean;
  /** How computer teammates play this match, in a game with a `squad`. Keep in state what you need. */
  squad?: SquadStart;
}

export interface MoveContext<C = any> extends SetupContext<C> {
  seat: Seat;
}

export interface BotContext<C = any> extends MoveContext<C> {
  strength: Strength;
}

/**
 * Changes `state` in place, or returns a replacement. Call `refuse()` to reject
 * the move. `args` comes from a player and must be checked.
 */
export type MoveFn<S, A = any, C = any> = (state: S, args: A, ctx: MoveContext<C>) => S | void;

export type Moves<S, C = any> = Record<string, MoveFn<S, any, C>>;

// Daily games

export interface Daily<C = any> {
  /**
   * Builds the day's shared content. Content an author uploads takes precedence.
   * `authored` waits for uploaded content. Omit it when players share only the seed.
   * Anything written in a game's files can reach players, so private data
   * belongs only in uploaded content.
   */
  content?: ((ctx: { day: string; random: Random }) => C) | 'authored';
  /** Ranked attempts per player per day. Defaults to 1. */
  attempts?: number;
  /**
   * Offers the daily match beside ordinary play. The daily match then has one
   * seat, and other matches use their own seed and have no limit. Check
   * `daily` in a board's `when` to count only one kind.
   */
  optional?: boolean;
  /**
   * About how many different daily puzzles the game makes before they repeat.
   * It limits how many earlier days the archive may add. Defaults to 30.
   */
  distinct?: number;
}

/** What a game's `data` reads to choose the files one match loads. */
export interface DataContext {
  seats: number;
  settings: Settings;
  day: string;
  daily: boolean;
  random: Random;
  /** Keys of the game's data files, sorted. Leaves out dated files. */
  keys: string[];
  /** `daily/<day>` in a daily match whose day has a file of its own, else null. */
  today: string | null;
}

// Leaderboards

export type Period = 'day' | 'week' | 'month' | 'all' | { from: string; to: string };
export type Keep = 'best' | 'first' | 'latest' | 'sum';

export interface Finish<C = any> extends Context<C> {
  seat: Seat;
  result: Result;
  /** True when `seat` is the only winner, plays for the winning team, or won a cooperative game. */
  won: boolean;
  /** How many seats were people. */
  humans: number;
}

interface BoardBase<S, C> {
  title: string;
  /** Defaults to `all`. */
  period?: Period;
  /**
   * Whether this finish counts. Defaults to always. The platform reads checks
   * of `daily`, `humans`, `seats`, and `won` ahead of time, so it offers ranked
   * play only where a board can be reached. Put those checks before any of `state`.
   */
  when?: (state: S, finish: Finish<C>) => boolean;
}

export interface ScoreBoard<S = any, C = any> extends BoardBase<S, C> {
  /** A number for this seat, null to skip it, or `time` for the server-measured duration,
   * which in real-time games is the time simulated. */
  score: ((state: S, finish: Finish<C>) => number | null) | 'time';
  /**
   * Breaks ties. Higher is better unless `order` is `asc`. `time` puts the
   * faster match first, by the server-measured duration.
   */
  tiebreak?: ((state: S, finish: Finish<C>) => number) | 'time';
  /** Defaults to `asc` for `time` and `desc` otherwise. */
  order?: 'asc' | 'desc';
  /** How one player's results combine. Defaults to `best`. */
  keep?: Keep;
  format?: 'number' | 'duration';
  /** Name of a registered ranking. Defaults to `points`. */
  ranking?: string;
  /**
   * Also counts matches that end in a forfeit, for every seat but the one
   * that forfeited. Suits boards that count wins. Defaults to false.
   */
  forfeits?: boolean;
  votes?: never;
}

/**
 * How players judge entries.
 * `pick` chooses a favorite among a few. `rate` gives one entry a labeled
 * rating. `split` answers one of an entry's two `choices`, and the entry
 * answered most evenly ranks highest. `play` judges entries inside the match
 * through `deal`.
 */
export type VoteStyle = 'pick' | 'rate' | 'split' | 'play';

/** When entries are judged. Results come out once judging ends. */
export interface Judging {
  /**
   * Judges entries only after the period ends. With `play`, each match is
   * dealt entries from the period before, for the whole of the next period.
   * Defaults to false.
   */
  after?: boolean;
  /**
   * Hours judging goes on after the period ends, up to 168. Defaults to 12,
   * or 24 when `after` is set. `play` ignores it.
   */
  hours?: number;
}

export interface VoteRules {
  /**
   * How players judge. With a style, votes are final, entries are dealt
   * fairly, standings stay sealed until results, and examples aren't ranked.
   * Leave it out only for boards made before styles.
   */
  style?: VoteStyle;
  /** The question over the ballot, such as "Which label is funnier?" */
  ask?: string;
  /**
   * Two to five choices for `rate`, worst first, such as
   * `['Flat', 'Fine', 'Brilliant']`. They score 1, 2, 3, and so on.
   */
  labels?: string[];
  /**
   * For `play` with range [0, 1], what a 1 means, as a past verb. `fooled`
   * reads "Fooled 14 of 20".
   */
  unit?: string;
  /** When entries are judged. Needs a `style`. */
  judging?: Judging;
  /**
   * How many of the best entries of finished rounds, up to 20, players are
   * shown after their turn. With `split` they can answer them, and with
   * `play` they can try them. Answers there don't change any ranking.
   */
  showcase?: number;
  /** Needed without a `style`. With `play` it defaults to [0, 1]. */
  range?: [min: number, max: number];
  /**
   * Votes one player may cast per period. With `pick` it counts picks.
   * Defaults to 8 with a `style`. With `play` it is unused: every judgment of
   * a dealt entry counts, in each match of the period.
   */
  perPlayer?: number;
  /** Votes one entry may receive. */
  perEntry?: number;
  tally?: 'sum' | 'average';
  /** Votes an entry needs before it is ranked. */
  minimum?: number;
  /**
   * Entries offered to a voter at a time, from 1 to 20. Defaults to 5.
   * With `pick`, how many to choose among, from 2 to 4, and 2 by default.
   */
  batch?: number;
  /** Where the rating control opens. When set, voters confirm each vote. */
  start?: number;
  /**
   * Only players with an entry in the period see entries and vote. With a
   * `style` it defaults to true, except for `play`, and anyone may judge
   * once the period has ended.
   */
  entrantsOnly?: boolean;
}

/** How an entry's text or list of strings is laid out. */
export type EntryFormat = 'text' | 'verse' | 'list' | 'tags';

/** A color in a scene. `accent`, `tint`, and `deep` follow the scene's accent. */
export type ScenePaint = 'ink' | 'paper' | 'soft' | 'faint' | 'muted' | 'accent' | 'tint' | 'deep';

/**
 * One shape of a scene. x grows right and y grows down.
 * `circle` and `oval` are placed by their center and `rect` by its top left.
 * `path` lists x and y in turn. `text` is centered on `at`. `drawing` is a
 * packed freehand drawing, stretched over the whole scene.
 * A closed shape without paint is filled with ink, and an open path is drawn in ink.
 */
export type SceneShape = {
  fill?: ScenePaint;
  /** The color of the outline. */
  line?: ScenePaint;
  /** Width of the outline. Defaults to a hundredth of the scene's shorter side. */
  width?: number;
  /** Where the shape has moved to over time: t, dx, dy in turn, with t in seconds. */
  move?: number[];
  /** Seconds from and until which the shape shows. */
  show?: [from: number, to: number];
} & (
  | { circle: [x: number, y: number, r: number] }
  | { oval: [x: number, y: number, rx: number, ry: number] }
  | {
      rect:
        | [x: number, y: number, w: number, h: number]
        | [x: number, y: number, w: number, h: number, round: number];
    }
  | {
      path: number[];
      closed?: boolean;
      smooth?: boolean;
      /** Seconds from and until which the line draws itself, as a pen would. */
      trace?: [from: number, to: number];
    }
  | { text: string; at: [x: number, y: number]; size?: number }
  | {
      drawing: string;
      /** Seconds from and until which the strokes draw themselves in turn. */
      trace?: [from: number, to: number];
    }
);

/** A picture made of shapes, which the app draws on ballots, results, and link previews. */
export type Scene = {
  width: number;
  height: number;
  /** Up to 150 shapes, back to front. */
  shapes: SceneShape[];
  accent?: Accent;
  /** What the picture shows, for screen readers. */
  label?: string;
  /** Seconds of motion, up to 12. Still pictures show the last moment. */
  time?: number;
  /** Plays the motion over and over. */
  loop?: boolean;
};

/** What players see of an entry on a board with a `style`. */
export type Entry = {
  title?: string;
  text?: string;
  lines?: string[];
  /** Words to set in bold in `text` and `lines`, such as fixed line endings. */
  bold?: string[];
  caption?: string;
  tags?: string[];
  /** A packed freehand drawing. */
  drawing?: string;
  scene?: Scene;
  /** The two answers of a `split` entry. */
  choices?: [string, string];
  /** A line shown only with the results, such as the answer to a riddle. */
  reveal?: string;
  /**
   * What people see before they play or open the entry, such as the first half
   * of a clue. It takes the place of `text`, `lines`, `bold`, and `choices`.
   * `title`, `caption`, `tags`, and the picture carry over unless it gives its own.
   */
  preview?: string | string[] | Omit<Entry, 'preview' | 'reveal'>;
};

/** An entry dealt into a match, or an example for a board with `deal`. */
export type Sample<E = any, K = any> = {
  entry: E;
  /** What only the rules may read. Null when there is none. */
  secret?: K;
  group?: string;
};

/** An entry dealt into a match. */
export interface Dealt<E = any, K = any> {
  /** The public entry. */
  entry: E;
  /** The hidden part, or null. Keep it out of `view` until it may be seen. */
  secret: K;
  /** The entry's group, or an empty string. */
  group: string;
  /** True for one of the board's examples. For the rules only: show it like any other entry. */
  example: boolean;
}

/** Deals other players' entries into each match, to be judged by playing them. */
export interface Deal<S = any, C = any> {
  /** Most entries dealt into one match, from 1 to 12. */
  count: number;
  /** Most entries of one `group` in a match. */
  each?: number;
  /**
   * The hidden part of this entry, such as its answer or a puzzle's layout.
   * Only the rules of later matches read it. Up to 8,000 characters.
   */
  secret?: (state: S, finish: Finish<C>) => Json;
  /** A short name that sorts entries, such as the question a fib answers. */
  group?: (state: S, finish: Finish<C>) => string;
  /**
   * A whole number in `votes.range` for each dealt entry, in the order
   * dealt. Higher is better. Null leaves one unjudged.
   */
  judge: (state: S, finish: Finish<C>) => (number | null)[];
}

export interface VoteBoard<S = any, C = any> extends BoardBase<S, C> {
  /**
   * What other players see and vote on, or null to skip. With a `style` it is
   * text, a list of strings, or an `Entry`. Text and lists follow `format`.
   * Older boards also take `colors` (hex colors) and `pixels` (rows of hex
   * colors), and show other keys as labeled fields.
   */
  entry: (state: S, finish: Finish<C>) => Json | null;
  votes: VoteRules;
  /** Defaults to `text` for a string and `list` for a list. */
  format?: EntryFormat;
  /**
   * Up to 10 entries from the game itself. With a `style` they fill gaps,
   * unmarked, and aren't ranked. On a board with `deal`, each is a `Sample`.
   */
  examples?: (ctx: Context<C>) => (Json | Sample<Json, Json>)[];
  /** What everyone answered this period, shown with entries. Needs a `style`. */
  prompt?: (ctx: Context<C>) => string | Entry | null;
  /** Deals entries into matches. Goes with `votes.style: 'play'`. */
  deal?: Deal<S, C>;
  score?: never;
}

export type BoardDef<S = any, C = any> = ScoreBoard<S, C> | VoteBoard<S, C>;

// Real time

export interface TickContext<C = any> extends SetupContext<C> {
  /** Index of this step, from 0. */
  step: number;
}

/** What a computer player of a real-time game reads. */
export interface TickBotContext<C = any> extends TickContext<C> {
  seat: Seat;
  strength: Strength;
}

/**
 * A fixed-step game. Keep `state` plain data and check every input.
 *
 * With one seat, the device runs it and the server replays the inputs, so the
 * player can see all of `state`, `content`, and the chance to come.
 *
 * With two to six seats, everyone plays at once in casual matches. Online, one
 * player's device runs the match and the others predict it, so keep `state`
 * under 4,000 characters and round numbers that move. Such games have no
 * `boards` or `daily`.
 */
export interface Realtime<S, I = any, C = any> {
  /** Fixed steps per second, up to 60. */
  rate: number;
  /** Longest allowed match, up to 18,000 steps. Reaching it ends the match. */
  maxSteps: number;
  /**
   * Advances one step. `inputs` are the inputs recorded for this step. With
   * several seats, `inputs[seat]` is the input that seat holds, which stays
   * until the seat sends another, or null before the first. Count presses
   * inside the input so none is missed, as `readPad` does.
   */
  tick: (state: S, inputs: I[], ctx: TickContext<C>) => S | void;
  /**
   * Plays one computer seat in a game with several seats, which needs this.
   * Returns the input to hold from now on, or null to keep holding the last.
   * Called every step, so do little work. Read `state` without changing it.
   */
  bot?: (state: S, ctx: TickBotContext<C>) => I | null | undefined;
  /**
   * Plays the game by itself, giving at most one input per step. Publishing
   * records a run with it to check that devices and the server agree and that
   * replays are fast enough.
   */
  sample?: (state: S, ctx: TickContext<C>) => I | null | undefined;
}

/**
 * Lets a match at an online table go on without players who hold it up.
 * Needs `turn`, a `view`, and online tables for two or more seats.
 */
export interface CarryOn<S, C = any> {
  /** Seconds without a move before a waiting player may carry on, from 15 to 600. Defaults to 60. */
  after?: number;
  /**
   * Moves the game on past `absent`, the seats whose turn it was, by skipping
   * or filling in their moves. `ctx.seat` is the waiting player who asked.
   * Always move on: games with `carryOn` offer no forfeit claim.
   */
  play: (state: S, absent: Seat[], ctx: MoveContext<C>) => S | void;
}

// Squads

/**
 * How people and computer teammates share a side. `switch`: people switch
 * into any computer teammate. `fixed`: each person keeps one player and every
 * computer teammate plays on its own.
 */
export type SquadControl = 'switch' | 'fixed';

/** The players a real-time team game fields on each side. */
export interface SquadDef {
  /** Players on each side, people and computer teammates together. */
  size: number;
  /** What players get unless they choose otherwise. Defaults to `switch`. */
  control?: SquadControl;
  /** False when `control` is the only way this game plays. Defaults to true. */
  choice?: boolean;
  /** One sentence on what each choice means in this game, in place of the usual words. */
  about?: Partial<Record<SquadControl, string>>;
  /** One sentence on players nobody controls, such as "Each side also has a computer goalie." */
  extra?: string;
}

/** The squad of one match. */
export interface SquadStart {
  control: SquadControl;
  /** The strength of the computer in each seat, or null for a person. */
  bots: (Strength | null)[];
  /** How well computer teammates play. */
  strength: Strength;
}

// The game

export interface GameDef<S, M extends Moves<S, C>, V = S, C = any> {
  name: string;
  description?: string;
  /** A fixed count or an inclusive range. Defaults to 1. For a group around one device, use `group`. */
  seats?: number | [min: number, max: number];
  /** Whether several people may share one device. Defaults to true when there is no `view`. */
  shared?: boolean;
  /**
   * Every seat plays on one side and wins or loses together. Setup and tables
   * treat the others as teammates, bots included, and each result is marked
   * `coop`. `end` names every seat as a winner or none.
   */
  coop?: boolean;
  /**
   * Plays only at online tables, each person on a device of their own. Needs
   * at least two seats and no daily match. Bots may still fill seats at casual tables.
   */
  onlineOnly?: boolean;
  /**
   * @deprecated Ignored. Players and their plans decide where a table's
   * matches run. Kept so games written with it still build.
   */
  serverHosted?: boolean;
  /**
   * Splits the seats into this many equal teams, or one team per name given.
   * Seats take turns across teams: with two, seats 0, 2, and 4 play together.
   * Players choose teams before an online match. `seats` must start and end
   * on multiples of the number of teams, and only multiples are played.
   */
  teams?: number | readonly string[];
  /**
   * For a real-time game with `teams` that always fields the same number of
   * players a side. Setup and lobbies say how many play and what computer
   * teammates do, and players choose whether they switch into them. Read the
   * choice from `ctx.squad` in `setup`. With `teamSport`, pass `sport.squad`.
   */
  squad?: SquadDef;
  /**
   * The people who play in person on one shared device. Write it after
   * `setup` when it has `hold` or `change`, so TypeScript knows their state.
   */
  group?: GroupDef<S, C>;
  /**
   * How a phone may be held to play. Every game plays upright (`portrait`, the
   * default). `any` also plays with the phone held sideways, where the page
   * gives the game the whole height of the screen. `useRoom().landscape` says
   * when that happens.
   */
  orientation?: 'portrait' | 'any';
  settings?: Record<string, Setting>;
  daily?: Daily<C>;
  /**
   * Loads files from the game's `data` folder into `ctx.content` as a match
   * starts. `true` takes `today`'s file, or else one picked at random. A
   * function returns a key, or a list of up to 8 keys for a list of values.
   * Takes the place of `daily.content`, and uploaded content still wins.
   * Only first-party games have data files.
   */
  data?: true | ((ctx: DataContext) => string | readonly string[]);

  setup: (ctx: StartContext<C>) => S;
  /** Seats that may act now. Omitted means every seat. */
  turn?: (state: S) => Seat | Seat[];
  /** Real-time games may leave this empty. */
  moves: M;
  /**
   * What one seat may see. `seat` is null for spectators. Omitted means everything.
   * This hides state, not the game's source: put private data in uploaded daily content.
   */
  view?: (state: S, seat: Seat | null) => V;
  end?: (state: S) => Result | null;
  /**
   * Lets waiting players carry on without those holding up the match, in
   * place of claiming a forfeit. The server keeps the time.
   */
  carryOn?: CarryOn<S, C>;
  /**
   * Chooses a move for a computer seat from that seat's view. Online, bots may
   * make up to 1000 moves in a row while no person can act.
   */
  bot?: (view: V, ctx: BotContext<C>) => MoveOf<M> | null;
  boards?: Record<string, BoardDef<S, C>>;
  realtime?: Realtime<S, any, C>;
}

type IsAny<T> = 0 extends 1 & T ? true : false;

/** The arguments a move takes after its name. */
export type ArgsOf<F> = F extends (...params: infer P) => any
  ? P extends [any, infer A, ...any[]]
    ? IsAny<A> extends true
      ? [args?: Json]
      : [args: A]
    : []
  : never;

export type MoveOf<M> = { [K in keyof M & string]: [name: K, ...ArgsOf<M[K]>] }[keyof M & string];

export interface Game<S = any, M extends Moves<S> = any, V = S, C = any>
  extends GameDef<S, M, V, C> {
  readonly '~game': true;
}

// The view

export interface SeatInfo {
  seat: Seat;
  name: string;
  bot: boolean;
  /** True when this device controls the seat. */
  local: boolean;
}

export type Outcome = { ok: true } | { ok: false; reason: string };

export type MoveSender<M> = <K extends keyof M & string>(
  name: K,
  ...args: ArgsOf<M[K]>
) => Promise<Outcome>;

/** Everything the host tells a view. Plain data. */
export interface Observation<V = any> {
  state: V;
  /** The seat this view acts for, or null when spectating. */
  me: Seat | null;
  seats: SeatInfo[];
  /** Seats that may act now. Empty once the match is over. */
  turn: Seat[];
  result: Result | null;
  settings: Settings;
  day: string;
  /** True in the day's shared match. False in practice. */
  daily?: boolean;
  /** Who is playing, in a game with a `group`. */
  group?: Group;
  /** Why the group can't change now. */
  hold?: string;
  /** Number of accepted moves. */
  seq: number;
  /** What this device needs to run a real-time match. Used by `useRealtime`. */
  run?: RunStart;
}

export interface ViewProps<G extends Game = Game>
  extends Observation<G extends Game<any, any, infer V, any> ? V : never> {
  move: MoveSender<G extends Game<any, infer M, any, any> ? M : never>;
  /** True when `me` may act now. */
  myTurn: boolean;
}
