// AI help with making games. Money is in US dollars.
import type { CheckReport, SourceFile, SourceFiles } from './editor';

/** The most AI help may spend in one platform day, across all makers, unless the server sets more. */
export const AI_DAILY_CAP = 2;
/** The part of the daily cap one maker may spend. Moderators may spend all of it. */
export const AI_MAKER_SHARE = 0.5;
export const PROMPT_MAX = 2000;

/** What an empty request about an icon asks for. */
export const NEW_ICON = 'Draw an icon for this game.';
export const OTHER_ICON = 'Draw a different icon for this game.';

/** `best` suits new games and large changes. `standard` is quicker and cheaper for small ones. */
export type AssistTier = 'best' | 'standard';
export const isTier = (t: unknown): t is AssistTier => t === 'best' || t === 'standard';
/** The tier a request gets unless the maker picks one. New games and long requests get the best. */
export const defaultTier = (prompt: string, fresh: boolean): AssistTier =>
  fresh || prompt.trim().length > 240 ? 'best' : 'standard';

/** What a request of one tier typically costs, in credits. */
export interface TierOffer {
  tier: AssistTier;
  /** A whole new game, with its icon. */
  create: number;
  /** A change to a game. */
  change: number;
}

/** One account's AI credits. */
export interface Credits {
  /** Left this month. */
  left: number;
  /** Given each month. */
  month: number;
  /** Left to spend today. */
  today: number;
  /** The most that may be spent in a day. */
  day: number;
  /** When the next month's credits arrive. */
  renewsAt: number;
}

/** `GET /api/assist` */
export interface AssistStatus {
  /** False when this server has no model configured for the caller. */
  enabled: boolean;
  /** True when today's budget, this maker's share of it, or their credits are used up. */
  spent: boolean;
  /** True when only this maker's share, or their credits for today, are used up. */
  share?: true;
  /** When the budget renews, in epoch milliseconds. */
  renewsAt: number;
  /** A new game still being built for the caller. */
  creating?: AssistJob;
  /** Present when the caller pays with credits. */
  credits?: Credits;
  /** Present when there is a choice of tier. */
  tiers?: TierOffer[];
  /** What drawing or changing an icon typically costs, in credits. */
  icon?: number;
  /** True until the caller confirms they are an adult with `POST /api/assist/adult`. */
  confirm?: true;
  /** True when a paid plan would open AI help to the caller. */
  offer?: true;
  /** True for moderators while no model is configured. */
  setup?: true;
}

/** `POST /api/assist/games` starts a new game from a description. */
export interface AssistCreate {
  prompt: string;
  tier?: AssistTier;
}

/** `POST /api/assist/games/:id`. The answer is an `AssistJob` to poll. */
export interface AssistRequest extends AssistCreate {
  /** The draft the maker is looking at. */
  seq: number;
  /** An earlier proposal to build on before accepting it. */
  from?: string;
  /** Draws or changes only the game's icon. An empty `prompt` asks for a new one. */
  icon?: true;
}

/**
 * One file a proposal changes. Null means the file doesn't exist on that side.
 * Only a drawn icon replaces a binary file, the picture it took the place of.
 */
export interface FileChange {
  path: string;
  before: SourceFile | null;
  after: string | null;
}

const sameFile = (a: SourceFile | null, b: SourceFile | null) =>
  a === b ||
  (typeof a === 'object' && typeof b === 'object' && !!a && !!b && a.base64 === b.base64);

/** `files` with `changes` applied, or taken back with `undo`. */
export function withChanges(files: SourceFiles, changes: FileChange[], undo = false): SourceFiles {
  const next = { ...files };
  for (const c of changes) {
    const f = undo ? c.before : c.after;
    if (f === null) delete next[c.path];
    else next[c.path] = f;
  }
  return next;
}

/** Whether `files` still hold the side of `changes` that applying, or undoing, them expects. */
export const changesFit = (files: SourceFiles, changes: FileChange[], undo = false) =>
  changes.every((c) =>
    sameFile(Object.hasOwn(files, c.path) ? files[c.path] : null, undo ? c.after : c.before),
  );

/**
 * `GET /api/assist/jobs/:job`. `POST .../cancel` stops or discards it,
 * `POST .../accept` applies it, and `POST .../preview` builds it to play.
 */
export interface AssistJob {
  id: string;
  /** The draft it belongs to. */
  game: string;
  /** What was asked. */
  prompt: string;
  /** When it was asked. */
  at: number;
  /** The draft's `seq` the proposal applies to. */
  seq: number;
  /** `drawing` while a finished new game gets its icon. Stopping then keeps the game. */
  status: 'thinking' | 'checking' | 'drawing' | 'done' | 'failed';
  /** True for a new game started from a description. */
  created?: true;
  /** True when the request is only about the game's icon. */
  icon?: true;
  /** What the proposal does, or why there is none. */
  summary?: string;
  /** Present only when the proposal passed the publish checks, or is a usable icon. */
  changes?: FileChange[];
  /** True once the changes are in the draft. */
  accepted?: true;
  /** True once the maker set it aside. */
  discarded?: true;
  report?: CheckReport;
  error?: string;
  /** Credits it cost. */
  credits?: number;
  /** True when the model wrote something the maker can report. */
  reportable?: true;
}

export const isRunning = (j: AssistJob | null | undefined) =>
  j?.status === 'thinking' || j?.status === 'checking' || j?.status === 'drawing';

/**
 * `GET /api/assist/games/:id`: recent requests about one game, newest first.
 * Only open proposals and accepted changes carry their `changes`.
 */
export type AssistHistory = AssistJob[];

/** What moderators see of a reported suggestion. */
export interface Suggestion {
  /** What the maker asked for. */
  prompt: string;
  summary: string;
  /** The model's own words, shortened when long. */
  answer: string;
  model: string;
  /** The icon it drew, as SVG. */
  icon?: string;
}

/** One day's spending. */
export interface DaySpend {
  cap: number;
  spent: number;
  /** Held for calls in progress. */
  reserved: number;
  calls: number;
}

/** `GET /api/assist/budget` and `POST` with `{ cap }`. Moderators only. */
export interface AssistBudget extends DaySpend {
  enabled: boolean;
  model: string | null;
  /** The model that draws icons. */
  iconModel?: string;
  /** The most `cap` may be. */
  max: number;
  renewsAt: number;
  /** Spending paid for with credits, when that is set up. */
  paid?: DaySpend & { accounts: number };
}
