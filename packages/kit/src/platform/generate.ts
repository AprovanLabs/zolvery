// Daily content a model generates for official games. Money is in US dollars.
import type { Random } from '../api';

export type { Random };

import type { AssistBudget } from './assist';
import type { BackfillBatch } from './series';

/** The most generated dailies may spend in one platform day, across all games. */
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
  /** Days ahead to keep filled. Defaults to 3. */
  ahead?: number;
  /** Tries at one day before it falls back. Defaults to 3. */
  tries?: number;
  /** OpenRouter model for this game, and its price as "input,output" if unknown. */
  model?: string;
  price?: string;
  /** Defaults to `medium`. */
  effort?: Effort;
  /** Most tokens one answer may use. Defaults to 6000. */
  maxOutput?: number;
  /** Holds each day's content until a moderator approves it. */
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
  /** Waiting for its first or next try. */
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

/** `GET /api/generate`. Moderators only. `max` is the highest cap allowed. */
export interface GenerateStatus extends AssistBudget {
  max: number;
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
