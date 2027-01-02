// Who pays for instances requested on demand: the operator for official games
// and the owner's AI credits for a maker's game.
import type { GeneratorKind } from 'zolvery/platform';
import type { Outcome } from '../assist/credits';
import type { PaidAi } from '../assist/service';
import type { Shortfall, Wallet } from '../core/ledger';

/** A request to be paid for. `id` is null before it is accepted. */
export interface Chargeable {
  id: number | null;
  /** The account that asked, or null once it is gone. */
  requester: string | null;
  game: string;
  /** The game's owner, or null for an official game. */
  owner: string | null;
  kind: GeneratorKind;
  count: number;
}

/** What pays for one request. Amounts are micro-dollars. */
export interface Funding {
  wallet: Wallet;
  owner: string;
  /**
   * The most one instance made by code may cost. It is held before the
   * instance is made and settled by the CPU time used. Model calls hold
   * their own quotes.
   */
  most?: number;
  /** What an instance made by code cost after `cpuMs`. Defaults to `most`. */
  cost?(cpuMs: number): number;
  /** Set when each instance is paid for on its own with credits. */
  each?: {
    /** What one instance typically costs. */
    typical: number;
    refusal: Record<Shortfall, string>;
    /** Ends the instance charged under `ref` and returns the credits it cost. */
    finish(ref: string, outcome: Outcome): Promise<number>;
  };
}

/** Finds what pays for a request. Null refuses it. */
export type Charger = (r: Chargeable) => Funding | null | Promise<Funding | null>;

/** Charges nothing. */
export const FREE: Wallet = {
  short: async () => null,
  reserve: async () => 0,
  settle: async () => {},
};

/** Moderators' requests: code is free and model calls draw on the game's daily budget. */
export const operatorPays =
  (ledger: Wallet): Charger =>
  ({ game, kind }) =>
    kind === 'model' ? { wallet: ledger, owner: game } : { wallet: FREE, owner: game };

/** A maker's request, paid from the credits of the game's owner. */
export const ownerPays = (ai: PaidAi, owner: string, typical: number): Funding => ({
  wallet: ai.wallet,
  owner,
  each: {
    typical,
    refusal: ai.refusal,
    finish: (ref, outcome) => ai.finish(owner, ref, outcome),
  },
});
