import type { Actor, Credits, Suggestion } from 'zolvery/platform';
import { serviceKey } from '../core/app';
import type { Shortfall, Wallet } from '../core/ledger';
import type { Outcome } from './credits';
import type { ModelProvider } from './provider';

/** Finished AI suggestions, offered by the assist feature. */
export interface Suggestions {
  /** A copy of what the model wrote for `owner`, or null once it has expired. */
  get(owner: string, job: string): Promise<{ game: string; suggestion: Suggestion } | null>;
}
export const SUGGESTIONS = serviceKey<Suggestions>('suggestions');

/**
 * Model use paid for with an account's AI credits, offered by the assist
 * feature while subscribers have a key. Look it up at request time.
 */
export interface PaidAi {
  /** The model for careful work. */
  model: ModelProvider;
  /** Whether `actor` may spend credits now. */
  allows(actor: Actor): boolean;
  /** Whether the account confirmed it belongs to an adult. */
  adult(player: string): Promise<boolean>;
  credits(player: string): Promise<Credits>;
  /** Charges `player` for calls. Give each piece of work its own `ref`. */
  wallet: Wallet;
  refusal: Record<Shortfall, string>;
  /** Ends the work charged under `ref` and returns the credits it cost. */
  finish(player: string, ref: string, outcome: Outcome): Promise<number>;
}
export const PAID_AI = serviceKey<PaidAi>('paid-ai');
