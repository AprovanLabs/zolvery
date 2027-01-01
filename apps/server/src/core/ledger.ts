// Daily AI budgets, kept in the database in micro-dollars. AI help, paid credits,
// generated dailies, and backfills each keep a ledger of their own.
import { platformDay } from 'zolvery/runtime';
import { BUDGET } from './config';
import { inTransaction, pause } from './db/store';
import { inBatches, isStoreError, type Store } from './store';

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

const KEEP_MS = 90 * 86_400_000;
/** Further tries of a settlement the database didn't take. */
const SETTLE_TRIES = 2;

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
  /** Hears what `owner` has used in all, whenever that changes. Runs inside the transaction. */
  changed?(owner: string, used: number): Promise<void>;
  /**
   * Runs inside the transaction that settles call `id`, once. `cost` is null when
   * unknown. Put changes to memory in `afterCommit`.
   */
  settled?(id: number, cost: number | null): Promise<void>;
}

/** What pays for one request's calls: the operator's budget or an account's credits. */
export interface Wallet {
  /** What stops `owner` from a call that costs at most `most` and typically `typical`. */
  short(owner: string, most: number, typical?: number): Promise<Shortfall | null>;
  /** Holds funds for one call of request `ref`. Null when they fall short. */
  reserve(owner: string, most: number, typical?: number, ref?: string): Promise<number | null>;
  /** Records what a call cost. Null charges the whole reservation. */
  settle(id: number, cost: number | null): Promise<void>;
}

export async function createLedger(store: Store, now: () => number, plan: LedgerPlan) {
  const table = `${plan.name}_spend`;
  const guard = () => store.guard(`ledger:${plan.name}`);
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

  /** Writes a settlement. Safe to repeat: only the first one counts. */
  async function record(id: number, known: number | null) {
    const update = () =>
      store.get<{ owner: string; day: string }>(
        `UPDATE ${table} SET cost = coalesce(?, reserved) WHERE id = ? AND cost IS NULL
         RETURNING ${plan.owner} AS owner, day`,
        known,
        id,
      );
    if (!plan.changed && !plan.settled) {
      await update();
      return;
    }
    await store.tx(async () => {
      await guard();
      const r = await update();
      if (!r) return;
      await plan.changed?.(r.owner, await usedBy(r.owner, r.day));
      await plan.settled?.(id, known);
    });
  }

  // Settlements the database refused. Their reservations still count, and nothing
  // more is reserved until they are written, which bounds how many there can be.
  const owed = new Map<number, number | null>();

  /** Writes settlements that failed before. Throws while they still fail. */
  async function flush() {
    for (const [id, known] of owed) {
      await record(id, known);
      owed.delete(id);
    }
  }

  let pruned = '';
  /** Forgets old spending, once a day. */
  async function prune() {
    const t = now();
    const day = period(t);
    if (plan.once || pruned === day) return;
    try {
      await inBatches(
        store,
        async (limit) =>
          (
            await store.run(
              `DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE at < ? LIMIT ?)`,
              t - KEEP_MS,
              limit,
            )
          ).changes,
      );
      pruned = day;
    } catch (e) {
      // Old rows can wait for the next reservation.
      console.error(`Couldn't prune the ${plan.name} ledger`, e);
    }
  }

  /** Work that belongs before a reservation and outside its transaction. */
  async function prepare() {
    if (inTransaction(store)) return;
    await flush();
    await prune();
  }

  return {
    spend,
    prepare,
    flush,
    /** What `owner` spent or holds today. */
    used: async (owner: string) => usedBy(owner),
    short: async (owner: string, micros: number) => short(owner, micros),
    async setCap(micros: number) {
      if (!Number.isInteger(micros) || micros < 0 || micros > (await most()))
        throw new RangeError('Cap out of range');
      await store.tx(async () => {
        await guard();
        await store.run(
          `INSERT INTO ${plan.name}_cap (id, cap) VALUES (1, ?)
           ON CONFLICT (id) DO UPDATE SET cap = excluded.cap`,
          micros,
        );
      });
    },
    /** Holds `micros` for one call. Null when that would pass today's cap or the owner's share. */
    async reserve(owner: string, micros: number): Promise<number | null> {
      if (!Number.isSafeInteger(micros) || micros < 0) throw new RangeError('Bad reservation');
      await prepare();
      return store.tx(async () => {
        await guard();
        const t = now();
        const day = period(t);
        if (await short(owner, micros, day)) return null;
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
    /**
     * Records what a call cost. Null charges the whole reservation. When the write
     * keeps failing, the cost is logged and kept to be written later, and this throws.
     */
    async settle(id: number, cost: number | null) {
      const known = cost !== null && Number.isFinite(cost) && cost >= 0 ? Math.ceil(cost) : null;
      if (inTransaction(store)) return record(id, known);
      for (let tried = 0; ; tried++) {
        try {
          await record(id, known);
          owed.delete(id);
          return;
        } catch (e) {
          if (tried < SETTLE_TRIES && isStoreError(e, 'conflict', 'unavailable', 'unknown')) {
            await pause(BUDGET.db.retryMs * 2 ** tried);
            continue;
          }
          owed.set(id, known);
          console.error(
            `Couldn't settle call ${id} in the ${plan.name} ledger at ${known === null ? 'its whole reservation' : `${known} micro-dollars`}. It stays reserved until written.`,
            e,
          );
          throw e;
        }
      }
    },
  };
}
export type Ledger = Awaited<ReturnType<typeof createLedger>>;
