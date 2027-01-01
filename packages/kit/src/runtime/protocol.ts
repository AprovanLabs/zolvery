import type {
  EntryFormat,
  Group,
  Json,
  Keep,
  Move,
  Period,
  Result,
  Sample,
  Seat,
  Setting,
  Settings,
  SquadControl,
  Strength,
  VoteRules,
} from '../api';
import type { Trace } from '../realtime/trace';
import type { Seed } from './chance';
import type { Wanted } from './data';
import type { GroupChoice, GroupLimits } from './group';

/** Bumped whenever the engine's wire format or behavior changes incompatibly. */
export const RUNTIME_VERSION = 1;

/** The logged move by which a waiting seat carries on without absent ones. Players can't send it. */
export const CARRY_ON = '~carryOn';

/** Seconds a `carryOn` game waits by default, and the range it may choose from. */
export const CARRY_WAIT = { usual: 60, least: 15, most: 600 } as const;

export const LIMITS = {
  stateBytes: 256 * 1024,
  moveBytes: 16 * 1024,
  seats: 12,
  group: 16,
  boards: 12,
  settings: 12,
  moves: 64,
  examples: 10,
  /** Entries dealt into one match, and characters of one's secret. */
  dealt: 12,
  secret: 8000,
} as const;

/** The kinds of ranked match: the day's, one person (perhaps with bots), or several people. */
export type MatchKind = 'daily' | 'solo' | 'online';

interface ManifestBoardBase {
  id: string;
  title: string;
  period: Period;
  ranking: string;
  /** The only kinds of match that can count. Absent when any can. See `counts`. */
  only?: MatchKind[];
}

export type ManifestBoard =
  | (ManifestBoardBase & {
      kind: 'score';
      source: 'score' | 'time';
      order: 'asc' | 'desc';
      keep: Keep;
      format: 'number' | 'duration';
      /** Present when the faster match wins ties. See `rankBy`. */
      tiebreak?: 'time';
      /** Present when forfeited matches count. */
      forfeits?: true;
    })
  | (ManifestBoardBase & {
      kind: 'votes';
      votes: Required<Pick<VoteRules, 'range' | 'perPlayer' | 'tally' | 'minimum'>> &
        Omit<VoteRules, 'range' | 'perPlayer' | 'tally' | 'minimum'>;
      format?: EntryFormat;
      /** Present on boards that deal entries into matches. */
      deal?: { count: number; each?: number };
    });

export type VoteManifest = Extract<ManifestBoard, { kind: 'votes' }>;

/** What the platform knows about a game without running it. Derived from the code. */
export interface Manifest {
  runtime: number;
  name: string;
  description: string;
  seats: { min: number; max: number };
  shared: boolean;
  /** Present when every seat plays on one side. */
  coop?: true;
  /** Present when the game is played only at online tables. */
  onlineOnly?: true;
  /** Names of the teams seats are split into. See `teamOf`. */
  teams?: string[];
  /** The players fielded on each side. See `GameDef.squad`. */
  squad?: ManifestSquad;
  /** Seconds without a move before waiting players may carry on without the rest. */
  carryOn?: number;
  /** Present when the game also plays on a phone held sideways. */
  orientation?: 'any';
  /** Present in a game for people in one room. Show players `playersOf()`, never `seats`. */
  group?: GroupLimits;
  settings: Record<string, Setting>;
  /**
   * With `optional`, hosts may also start ordinary matches. See `isDaily`.
   * `generated` games need no uploaded content; `seeded` ones use none at all.
   * `distinct` is about how many different puzzles the game makes.
   */
  daily: {
    attempts: number;
    generated: boolean;
    seeded?: true;
    optional?: true;
    distinct?: number;
  } | null;
  boards: ManifestBoard[];
  realtime: { rate: number; maxSteps: number } | null;
  moves: string[];
  hasBot: boolean;
  hasView: boolean;
}

/** A game's `squad` with its defaults. The setting `squad` holds the choice when `choice` is true. */
export interface ManifestSquad {
  size: number;
  control: SquadControl;
  choice: boolean;
  about?: Partial<Record<SquadControl, string>>;
  extra?: string;
}

export interface MatchSeat {
  name: string;
  bot: Strength | null;
}

export interface MatchConfig {
  seed: Seed;
  day: string;
  seats: MatchSeat[];
  settings?: Settings;
  /** Who plays a game with a `group`. */
  group?: GroupChoice;
  /** False starts an ordinary match, or practice of a game that is only daily. */
  daily?: boolean;
  /** Author-supplied daily content. Overrides `daily.content`. */
  content?: Json;
  /** Seeds the player's own chance. Without it, `seed` does. */
  personal?: Seed;
  /** Entries dealt into the match. Examples fill the rest. */
  dealt?: Sample<Json, Json>[];
  /** Plays only the dealt entry, unranked. */
  challenge?: boolean;
  /** The player already entered this period of the board that deals. */
  entered?: boolean;
}

/** The complete, serializable state of a match. Holds secrets; never send it to a view. */
export interface Match {
  seed: Seed;
  cursor: number;
  day: string;
  seats: MatchSeat[];
  settings: Settings;
  group?: Group;
  /** The id the next player to join gets. */
  joined?: number;
  /** Why the group can't change now. */
  hold?: string;
  /** True in the day's shared match. Hosts that enforce limits should rely on `isDaily`. */
  daily?: boolean;
  content: Json;
  state: Json;
  turn: Seat[];
  result: Result | null;
  seq: number;
  /** Real-time steps taken. */
  step: number;
  /** How many entries were dealt, examples included. */
  dealt?: number;
  /** Host ids of the dealt entries that came from players, in order. */
  dealing?: string[];
}

export interface LoggedMove {
  seat: Seat;
  move: Move;
}

/** One seat's contribution to one board when a match ends. */
export type BoardEntry =
  | { board: string; seat: Seat; kind: 'score'; value: number; tiebreak: number }
  | { board: string; seat: Seat; kind: 'time'; tiebreak: number }
  | {
      board: string;
      seat: Seat;
      kind: 'votes';
      /** Null when the match only judged dealt entries. */
      entry: Json;
      /** The board's examples, carried by its first entry. */
      examples?: Json[];
      prompt?: Json;
      secret?: Json;
      group?: string;
      /** A value for each dealt entry. */
      judged?: (number | null)[];
      /** Host ids of the dealt entries `judged` begins with. */
      dealing?: string[];
    };

export type Step = { ok: true; match: Match } | { ok: false; reason: string };

/** Every operation the engine answers. This is the only way into a game's rules. */
export interface Operations {
  describe: { in: Record<string, never>; out: Manifest };
  start: { in: MatchConfig; out: Match };
  move: { in: { match: Match; seat: Seat; move: Move }; out: Step };
  bot: { in: { match: Match; seat: Seat; strength?: Strength }; out: Move | null };
  view: { in: { match: Match; seat: Seat | null }; out: Json };
  entries: { in: { match: Match }; out: BoardEntry[] };
  /**
   * Advances a real-time match. `inputs[i]` holds the inputs for step i of this
   * batch. With several seats, `bots` lets computer players fill those seats.
   */
  advance: {
    in: { match: Match; inputs: Json[][]; bots?: (Strength | null)[] };
    out: Match;
  };
  /** Records up to `steps` steps played by `realtime.sample`. */
  sample: { in: { match: Match; steps: number }; out: Trace };
}

export type Operation = keyof Operations;

/** The function a compiled rules bundle evaluates to. */
export type Guest = (op: Operation, input: unknown) => Reply;

export type Reply =
  | { ok: true; value: unknown }
  /** `data` names the files a starting match needs as its content. */
  | { ok: false; error: string; data?: Wanted };
