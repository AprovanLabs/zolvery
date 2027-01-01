// Daily AI budgets, kept in SQLite in micro-dollars. AI help and generated
// dailies each keep a ledger of their own.
import { setTimeout as sleep } from 'node:timers/promises';
import { AI_DAILY_CAP, AI_MAKER_SHARE } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import type { Store } from '../core/store';
import {
  MICROS,
  ModelError,
  type ModelProvider,
  type ModelReply,
  type ModelRequest,
} from './provider';

export const LEDGER_SQL = `
CREATE TABLE assist_spend (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  player TEXT REFERENCES players (id) ON DELETE SET NULL,
  reserved INTEGER NOT NULL,
  cost INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX assist_spend_day ON assist_spend (day);
CREATE INDEX assist_spend_player ON assist_spend (player);
CREATE TABLE assist_cap (id INTEGER PRIMARY KEY CHECK (id = 1), cap INTEGER NOT NULL);
`;

/** Tables for another ledger, whose spending is charged to a named account. */
export const ledgerSql = (name: string) => `
CREATE TABLE ${name}_spend (
  id INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  account TEXT NOT NULL,
  reserved INTEGER NOT NULL,
  cost INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX ${name}_spend_day ON ${name}_spend (day, account);
CREATE TABLE ${name}_cap (id INTEGER PRIMARY KEY CHECK (id = 1), cap INTEGER NOT NULL);
`;

export const HARD_CAP = AI_DAILY_CAP * MICROS;
const KEEP_MS = 90 * 86_400_000;

export interface Spend {
  cap: number;
  spent: number;
  reserved: number;
  calls: number;
}

/** Which limit a call would pass: everyone's, the maker's own for today, or their balance. */
export type Shortfall = 'all' | 'share' | 'balance';

export interface LedgerPlan {
  /** Prefix of the `<name>_spend` and `<name>_cap` tables. */
  name: string;
  /** The most a day may cost, in micro-dollars. */
  cap: number | (() => Promise<number>);
  /** Column naming who pays, and the SQL that stores one parameter there. */
  owner: string;
  ownerValue: string;
  /** Whether `owner`, having used `used` today, may hold `micros` more. */
  allows(owner: string, used: number, micros: number, cap: number): Promise<boolean>;
  /** The cap holds for all time, so spending is never forgotten. */
  once?: boolean;
  /** Hears what `owner` has used in all, whenever that changes. */
  changed?(owner: string, used: number): Promise<void>;
}

/** The operator's budget for AI help. `whole` names those who may spend all of it. */
export const assistPlan = (cap = HARD_CAP, whole = async (_: string) => false): LedgerPlan => ({
  name: 'assist',
  cap,
  owner: 'player',
  ownerValue: '(SELECT id FROM players WHERE id = ?)',
  // A maker's first call of the day may pass the share, so a low cap or a
  // costly model still allows one.
  allows: async (owner, used, micros, cap) =>
    used === 0 || used + micros <= cap * AI_MAKER_SHARE || (await whole(owner)),
});

/** What pays for one request's calls: the operator's budget or an account's credits. */
export interface Wallet {
  /** What stops `owner` from a call that costs at most `most` and typically `typical`. */
  short(owner: string, most: number, typical?: number): Promise<Shortfall | null>;
  /** Holds funds for one call of request `ref`. Null when they fall short. */
  reserve(owner: string, most: number, typical?: number, ref?: string): Promise<number | null>;
  /** Records what a call cost. Null charges the whole reservation. */
  settle(id: number, cost: number | null): Promise<void>;
}

export async function createLedger(store: Store, now = () => Date.now(), plan = assistPlan()) {
  const table = `${plan.name}_spend`;
  const most = async () => (typeof plan.cap === 'number' ? plan.cap : await plan.cap());
  const cap = async () => {
    const top = await most();
    return Math.min(
      top,
      (await store.get<{ cap: number }>(`SELECT cap FROM ${plan.name}_cap`))?.cap ?? top,
    );
  };

  const period = (t = now()) => (plan.once ? 'all' : platformDay(t));

  const spend = async (day = period()): Promise<Spend> => ({
    cap: await cap(),
    ...(await store.get<Omit<Spend, 'cap'>>(
      `SELECT coalesce(sum(cost), 0) AS spent,
         coalesce(sum(CASE WHEN cost IS NULL THEN reserved END), 0) AS reserved,
         count(*) AS calls
       FROM ${table} WHERE day = ?`,
      day,
    ))!,
  });

  const usedBy = async (owner: string, day = period()) =>
    (await store.get<{ used: number }>(
      `SELECT coalesce(sum(coalesce(cost, reserved)), 0) AS used FROM ${table} WHERE day = ? AND ${plan.owner} = ?`,
      day,
      owner,
    ))!.used;

  /** What stops `owner` from holding `micros` on `day`, if anything. */
  async function short(owner: string, micros: number, day = period()): Promise<Shortfall | null> {
    const s = await spend(day);
    if (s.cap === 0 || s.spent + s.reserved + micros > s.cap) return 'all';
    return (await plan.allows(owner, await usedBy(owner, day), micros, s.cap)) ? null : 'share';
  }

  // Calls cut off by a restart may have been billed.
  await store.run(`UPDATE ${table} SET cost = reserved WHERE cost IS NULL`);

  return {
    spend,
    /** What `owner` spent or holds today. */
    used: async (owner: string) => usedBy(owner),
    short: async (owner: string, micros: number) => short(owner, micros),
    async setCap(micros: number) {
      if (!Number.isInteger(micros) || micros < 0 || micros > (await most()))
        throw new RangeError('Cap out of range');
      await store.run(
        `INSERT INTO ${plan.name}_cap (id, cap) VALUES (1, ?)
         ON CONFLICT (id) DO UPDATE SET cap = excluded.cap`,
        micros,
      );
    },
    /** Holds `micros` for one call. Null when that would pass today's cap or the owner's share. */
    async reserve(owner: string, micros: number): Promise<number | null> {
      if (!Number.isSafeInteger(micros) || micros < 0) throw new RangeError('Bad reservation');
      return store.tx(async () => {
        const t = now();
        const day = period(t);
        if (await short(owner, micros, day)) return null;
        if (!plan.once) await store.run(`DELETE FROM ${table} WHERE at < ?`, t - KEEP_MS);
        const { id } = (await store.get<{ id: number }>(
          `INSERT INTO ${table} (day, ${plan.owner}, reserved, at)
           VALUES (?, ${plan.ownerValue}, ?, ?) RETURNING id`,
          day,
          owner,
          micros,
          t,
        ))!;
        await plan.changed?.(owner, await usedBy(owner, day));
        return id;
      });
    },
    /** Records what a call cost. Null charges the whole reservation. */
    async settle(id: number, cost: number | null) {
      const known = cost !== null && Number.isFinite(cost) && cost >= 0 ? Math.ceil(cost) : null;
      await store.run(
        `UPDATE ${table} SET cost = coalesce(?, reserved) WHERE id = ? AND cost IS NULL`,
        known,
        id,
      );
      if (!plan.changed) return;
      const r = await store.get<{ owner: string; day: string }>(
        `SELECT ${plan.owner} AS owner, day FROM ${table} WHERE id = ?`,
        id,
      );
      if (r) await plan.changed(r.owner, await usedBy(r.owner, r.day));
    },
  };
}
export type Ledger = Awaited<ReturnType<typeof createLedger>>;

/** How long to wait before trying a refused call again, or null to give up. */
function waitBefore(e: unknown, tried: number, waited: number): number | null {
  const R = BUDGET.modelRetry;
  // Only a refusal that cost nothing is safe to repeat under the same reservation.
  if (!(e instanceof ModelError) || !e.retry || e.cost !== 0 || tried >= R.tries) return null;
  const backoff = R.backoffMs * 2 ** tried;
  const least = Math.max(backoff, e.retry.afterMs ?? 0);
  if (waited + least > R.waitMs) return null;
  return Math.min(least + Math.random() * backoff * 0.25, R.waitMs - waited);
}

/**
 * Makes a call that `held` reserved and settles it once. A call the provider
 * turned away for now is tried again, each try with `callMs` of its own. After
 * `closed()` the reservation stays and is charged on the next start.
 */
export async function metered(
  ledger: Pick<Wallet, 'settle'>,
  provider: ModelProvider,
  held: number,
  request: ModelRequest,
  signal: AbortSignal,
  closed: () => boolean,
  callMs: number,
): Promise<ModelReply> {
  let cost: number | null = null;
  try {
    for (let tried = 0, waited = 0; ; tried++) {
      cost = null;
      try {
        const limit = AbortSignal.any([signal, AbortSignal.timeout(callMs)]);
        const reply = await provider.complete(request, limit);
        cost = reply.cost;
        return reply;
      } catch (e) {
        if (e instanceof ModelError) cost = e.cost;
        const wait = signal.aborted ? null : waitBefore(e, tried, waited);
        if (wait === null) throw e;
        const why = (e as ModelError).reason ?? 'busy';
        console.error(
          `${provider.model} is busy (${why}). Trying again in ${Math.ceil(wait / 1000)} s.`,
        );
        waited += wait;
        // Stopped while waiting, the call still cost nothing.
        await sleep(wait, null, { signal }).catch(() => {
          throw e;
        });
      }
    }
  } finally {
    if (!closed()) await ledger.settle(held, cost);
  }
}
