// Daily content generated on request, by a model or by code. Money is in US dollars.
import type { Move, Random, Strength } from '../api';

export type { Random };

import type { AssistBudget, AssistStatus } from './assist';
import type { BackfillBatch } from './series';

/** The most generated dailies for official games may spend in one platform day. */
export const GENERATE_DAILY_CAP = 10;

export type Effort = 'low' | 'medium' | 'high';

/** What a generator knows while it makes one day's content. */
export interface Making<C = any> {
  /** The day the content is for, `YYYY-MM-DD`. */
  day: string;
  /** Unpredictable chance, fresh for every try. */
  random: Random;
  /** Content stored for nearby days, nearest first. */
  recent: C[];
  /** The game's built-in content for this day. */
  builtIn: C;
  /** Kept across the tries at this day in one run, so a retry can repair earlier work. */
  memo: Map<string, any>;
  /**
   * Asks the model and returns its answer, parsed as JSON. Each call is paid
   * from the game's budget. `sample` is what a stand-in model answers in
   * development and tests.
   */
  ask(prompt: string, o: { sample: unknown; maxOutput?: number; effort?: Effort }): Promise<any>;
}

/** Questions a second model call answers without seeing the solution. */
export interface Quiz {
  prompt: string;
  /** Throws to reject the content. The message goes back to the writer. */
  grade(answer: any): void;
  sample: unknown;
}

/**
 * How one official game's daily content is generated. Default-export it from
 * `apps/server/src/generate/games/<slug>.ts`. The game needs
 * built-in `daily.content`, which players get on any day generation misses.
 * Throw an `Error` from any function to reject what the model wrote.
 */
export interface Generator<C = any> {
  /** Most dollars this game may spend per platform day. */
  budget: number;
  /** Tries at one day before it falls back. Defaults to 3. */
  tries?: number;
  /** OpenRouter model for this game, from Anthropic or OpenAI, and its price as "input,output" if unknown. */
  model?: string;
  price?: string;
  /** Defaults to `medium`. */
  effort?: Effort;
  /** Most tokens one answer may use. Defaults to 6000. */
  maxOutput?: number;
  /** Holds each day's content until a moderator approves it, even where that is turned off. */
  approval?: boolean;
  /** Requires the game's bot to win with the content. */
  solve?: boolean;
  /** What the model is making and the standard it must meet. */
  brief: string;
  make(m: Making<C>): Promise<C>;
  /** Checks content beyond what the rules do. */
  check?(content: C, recent: C[]): void;
  /** Content as a reviewer reads it, answers included. Defaults to JSON. */
  describe?(content: C): string;
  /** What else the reviewer should reject. */
  criteria?: string;
  quiz?(content: C): Quiz;
}

export type GeneratedStatus =
  /** Left unmade by the schedule that once filled days. */
  | 'waiting'
  | 'making'
  /** Out of tries, or refused by a newer version. Players get the built-in content. */
  | 'failed'
  /** Waiting for a moderator. */
  | 'held'
  | 'stored'
  /** Content a moderator uploaded takes its place. */
  | 'replaced'
  /** Withdrawn by a moderator. */
  | 'dropped';

export interface GeneratedDay {
  day: string;
  status: GeneratedStatus;
  tries: number;
  /** Why the last try failed. */
  error: string | null;
  model: string | null;
  /** Held or stored content, as a reviewer reads it. */
  preview?: string;
}

export interface GeneratedGame {
  game: string;
  name: string;
  /** False when this server doesn't generate for the game. */
  active: boolean;
  model: string | null;
  budget: number;
  spent: number;
  days: GeneratedDay[];
}

/** `GET /api/generate`. Moderators only. */
export interface GenerateStatus extends AssistBudget {
  games: GeneratedGame[];
}

/** `GET /api/generate/batches/:id?before=YYYY-MM-DD`. Days of one batch of past days, newest first. */
export interface GeneratedBatch {
  batch: BackfillBatch;
  game: string;
  name: string;
  days: GeneratedDay[];
  before: string | null;
}

/** What a generator written in code knows while it makes one instance. */
export interface CodeMaking<C = any>
  extends Pick<Making<C>, 'day' | 'random' | 'recent' | 'builtIn'> {
  /** Text that differs on every try, for generators that take a seed. */
  seed: string;
  /** The level chosen for this day. */
  level: Strength;
  /** One fresh line from the `make` or `maker` given to `fill`, at this day's level unless told. */
  draw(level?: Strength): string;
}

/** What proves an instance playable: a win for seat 0, any ending, or only a start. */
export type CodeProof = 'win' | 'finish' | 'start';

/**
 * How the server makes more of one game's daily content in code. Export it as
 * `export const supply = {...}` from `scripts/puzzles/<slug>.ts`. Every field
 * is optional: `{}` reuses the `make` and `same` given to `fill`. Instances
 * that pass every check are scheduled without review.
 */
export interface CodeGenerator<C = any> {
  /** One level, or seven from Monday to Sunday. Defaults to `medium`. */
  level?: Strength | readonly Strength[];
  /** Makes one instance when it isn't a single line from `fill`. Null tries again. */
  make?(m: CodeMaking<C>): C | null | Promise<C | null>;
  /** The same text for copies of one instance. Defaults to `fill`'s `same`. */
  same?(content: C): string;
  /** Throws to reject an instance. */
  check?(content: C, recent: C[]): void;
  /** Moves for seat 0 that solve it on `day`, when the game's bot can't. */
  solve?(content: C, day: string): Move[];
  /** Defaults to `win`. `finish` suits scored games without a winner. `start` requires `check`. */
  proof?: CodeProof;
  /** `week` gives one instance to all seven days, Monday to Sunday. Defaults to `day`. */
  span?: 'day' | 'week';
  /** Instances the game ships, when they aren't in `fill`'s bank. */
  bank?: readonly C[];
}

/** Whether code or a model makes a game's instances. */
export type GeneratorKind = 'code' | 'model';

/** A game that more instances can be requested for. */
export interface RequestableGame {
  game: string;
  name: string;
  icon: string | null;
  kind: GeneratorKind;
  /** How long one instance lasts. */
  span: 'day' | 'week';
  /** Most instances one request may ask for now. 0 when no days are free. */
  most: number;
  /** Days after today with stored content, and the last of them. */
  ahead: number;
  until: string | null;
  /** About how many different puzzles the game ships, when it says. */
  builtIn: number | null;
  /** Whether each instance waits for approval. */
  approval: boolean;
}

export interface RequestFailure {
  day: string;
  error: string;
}

/** Instances someone asked for, made in the background. */
export interface GenerateRequest extends BackfillBatch {
  game: string;
  name: string;
  kind: GeneratorKind;
  span: 'day' | 'week';
  /** True while this request's instances are being made. Others wait their turn. */
  active: boolean;
  /** Instances given up on, and the latest reasons, newest first. */
  failed: number;
  failures: RequestFailure[];
  /** The first and last day filled. */
  from: string | null;
  to: string | null;
  at: number;
  /** AI credits it used, when its game's owner paid. */
  credits?: number;
}

/** `GET /api/generate/requests`. Moderators only. */
export interface GenerateRequests {
  games: RequestableGame[];
  /** Newest first. */
  requests: GenerateRequest[];
}

/** `POST /api/generate/requests`, which answers with `GenerateRequests`. Stop one with `POST /api/generate/batches/:id/stop`. */
export interface NewGenerateRequest {
  game: string;
  count: number;
}

/** Most characters of an example a maker gives for generated puzzles. */
export const EXAMPLE_MAX = 6000;

/** `GET /api/games/:slug/generate`. What a maker's own game offers for puzzles made with AI. */
export interface MakerGeneration {
  /** The owner's standing with AI credits. `enabled` is false when they can't ask. */
  ai: AssistStatus;
  /** Most puzzles one request may ask for now. 0 when no days are free. */
  most: number;
  /** True when the game has no content to model new puzzles on, so an example is needed. */
  needsExample: boolean;
  /** True when new puzzles wait for review before players get them. */
  reviewed: boolean;
  /** What the owner asked for last time. */
  prompt: string;
  /** Newest first. */
  requests: GenerateRequest[];
}

/**
 * `POST /api/games/:slug/generate`, which answers with `MakerGeneration`.
 * `POST /api/games/:slug/generate/:id/stop` stops a request.
 */
export interface NewMakerGeneration {
  count: number;
  /** What the puzzles should be like. May be empty. */
  prompt?: string;
  /** Content of one day to model new puzzles on. Defaults to the game's own. */
  example?: unknown;
}
