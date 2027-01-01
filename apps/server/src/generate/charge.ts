// Who pays for instances requested on demand. Charging a requester's credits
// later means giving `GENERATE.charge` another `Charger`.
import type { GeneratorKind } from 'zolvery/platform';
import type { Wallet } from '../core/ledger';

/** A request to be paid for. `id` is null before it is accepted. */
export interface Chargeable {
  id: number | null;
  /** The account that asked, or null once it is gone. */
  requester: string | null;
  game: string;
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
