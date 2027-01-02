// Daily AI budgets, kept in the database in micro-dollars. AI help, paid credits,
// generated dailies, and backfills each keep a ledger of their own. Voice keeps a tally.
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

/** The table for a tally. */
export const tallySql = (name: string) => `
CREATE TABLE ${name}_tally (
  day TEXT NOT NULL,
  account TEXT NOT NULL,
  calls INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  PRIMARY KEY (day, account)
);
CREATE INDEX ${name}_tally_account ON ${name}_tally (account);
CREATE TABLE ${name}_cap (id INTEGER PRIMARY KEY CHECK (id = 1), cap INTEGER NOT NULL);
`;

export interface TallyPlan {
  /** Prefix of the `<name>_tally` table. */
  name: string;
  /** The most a day may cost until `setCap` changes it, and the most that may be, in micro-dollars. */
  cap: number;
  most: number;
  /** Calls one account may make a day. */
  calls: number;
  /** Accounts counted in one day. */
  accounts: number;
}

interface Tallied {
  calls: number;
  cost: number;
  held: number;
}

/**
 * A ledger for very many cheap calls. It counts in memory and keeps one row per
 * account and day, written by `flush()`. A crash loses what wasn't flushed, so
 * it suits abuse limits and not money owed.
 */
export async function createTally(store: Store, now: () => number, plan: TallyPlan) {
  const table = `${plan.name}_tally`;
  let day = platformDay(now());
  let accounts = new Map<string, Tallied>();
  let total = { calls: 0, cost: 0, held: 0 };
  /** Rows changed since the last flush. */
  let dirty = new Map<string, { day: string; account: string; t: Tallied }>();
  const holds = new Map<
    number,
    { t: Tallied; all: typeof total; most: number; day: string; account: string }
  >();
  let next = 0;
  const saved = await store.get<{ cap: number }>(`SELECT cap FROM ${plan.name}_cap`);
  let cap = Math.min(plan.most, saved?.cap ?? plan.cap);

  for (const r of await store.all<{ account: string; calls: number; cost: number }>(
    `SELECT account, calls, cost FROM ${table} WHERE day = ?`,
    day,
  )) {
    accounts.set(r.account, { calls: r.calls, cost: r.cost, held: 0 });
    total.calls += r.calls;
    total.cost += r.cost;
  }

  const prune = () =>
    inBatches(store, async (limit) => {
      const old = await store.get<{ day: string }>(
        `SELECT day FROM ${table} WHERE day < ? ORDER BY day LIMIT 1`,
        platformDay(now() - KEEP_MS),
      );
      if (!old) return 0;
      await store.run(
        `DELETE FROM ${table} WHERE day = ? AND account IN (SELECT account FROM ${table} WHERE day = ? LIMIT ?)`,
        old.day,
        old.day,
        limit,
      );
      return limit;
    });
  await prune();

  const roll = () => {
    const today = platformDay(now());
    if (today === day) return;
    day = today;
    accounts = new Map();
    total = { calls: 0, cost: 0, held: 0 };
    prune().catch((e) => console.error(e));
  };
  const touch = (d: string, account: string, t: Tallied) =>
    dirty.set(`${d} ${account}`, { day: d, account, t });

  const short = (owner: string, most: number, calls = plan.calls): Shortfall | null => {
    roll();
    const t = accounts.get(owner);
    if (cap === 0 || total.cost + total.held + most > cap) return 'all';
    if (!t && accounts.size >= plan.accounts) return 'all';
    return (t?.calls ?? 0) >= calls ? 'share' : null;
  };

  let writing: Promise<void> = Promise.resolve();
  const write = async () => {
    const batch = dirty;
    dirty = new Map();
    try {
      for (const [key, r] of batch) {
        await store.run(
          `INSERT INTO ${table} (day, account, calls, cost) VALUES (?, ?, ?, ?)
           ON CONFLICT (day, account) DO UPDATE SET calls = excluded.calls, cost = excluded.cost`,
          r.day,
          r.account,
          r.t.calls,
          r.t.cost,
        );
        batch.delete(key);
      }
    } finally {
      for (const [key, r] of batch) if (!dirty.has(key)) dirty.set(key, r);
    }
  };
  const flush = () => {
    const done = writing.then(write);
    writing = done.catch(() => {});
    return done;
  };

  return {
    /** `calls` replaces the plan's limit for this owner. */
    short: async (owner: string, most: number, calls?: number) => short(owner, most, calls),
    async reserve(owner: string, most: number, calls?: number) {
      if (short(owner, most, calls)) return null;
      let t = accounts.get(owner);
      if (!t) {
        t = { calls: 0, cost: 0, held: 0 };
        accounts.set(owner, t);
      }
      t.calls++;
      t.held += most;
      total.calls++;
      total.held += most;
      touch(day, owner, t);
      holds.set(++next, { t, all: total, most, day, account: owner });
      return next;
    },
    async settle(id: number, cost: number | null) {
      const h = holds.get(id);
      if (!h) return;
      holds.delete(id);
      const paid = cost !== null && Number.isFinite(cost) && cost >= 0 ? Math.ceil(cost) : h.most;
      for (const x of [h.t, h.all]) {
        x.held -= h.most;
        x.cost += paid;
      }
      if (h.account) touch(h.day, h.account, h.t);
    },
    /** Calls `owner` has left today. */
    left(owner: string, calls = plan.calls) {
      roll();
      return Math.max(0, calls - (accounts.get(owner)?.calls ?? 0));
    },
    spend(): Spend & { accounts: number } {
      roll();
      return {
        cap,
        spent: total.cost,
        reserved: total.held,
        calls: total.calls,
        accounts: accounts.size,
      };
    },
    flush,
    async setCap(micros: number) {
      if (!Number.isInteger(micros) || micros < 0 || micros > plan.most)
        throw new RangeError('Cap out of range');
      await store.run(
        `INSERT INTO ${plan.name}_cap (id, cap) VALUES (1, ?)
         ON CONFLICT (id) DO UPDATE SET cap = excluded.cap`,
        micros,
      );
      cap = micros;
    },
    /** Calls and cost over the last `days`, today included. */
    async over(days: number) {
      roll();
      await flush();
      const before = (await store.get<{ calls: number; cost: number }>(
        `SELECT coalesce(sum(calls), 0) AS calls, coalesce(sum(cost), 0) AS cost
         FROM ${table} WHERE day > ? AND day < ?`,
        platformDay(now() - days * 86_400_000),
        day,
      ))!;
      return { calls: before.calls + total.calls, spent: before.cost + total.cost };
    },
    /** Forgets an account. Call inside the transaction that deletes it. */
    async forget(owner: string) {
      await store.run(`DELETE FROM ${table} WHERE account = ?`, owner);
      store.afterCommit(() => {
        accounts.delete(owner);
        for (const [key, r] of dirty) if (r.account === owner) dirty.delete(key);
        for (const h of holds.values()) if (h.account === owner) h.account = '';
        // A flush under way may have written the row back.
        writing = writing
          .then(() => store.run(`DELETE FROM ${table} WHERE account = ?`, owner))
          .then(
            () => {},
            (e) => console.error(e),
          );
      });
    },
  } satisfies Wallet & Record<string, unknown>;
}
