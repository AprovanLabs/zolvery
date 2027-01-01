import { AsyncLocalStorage } from 'node:async_hooks';
import { BUDGET } from '../config';
import { isStoreError, retryable, StoreError } from './errors';
import { bind, bytes, ident, type Param, unportable, type Value } from './sql';

/** A statement of a migration's DSQL form. `batch` takes a limit and repeats until it changes nothing. */
export type DsqlStatement = string | { batch: string };

/**
 * One append-only migration step, written for SQLite. Other databases derive theirs
 * from it. A step that rewrites rows gives `dsql`, run after the derived schema changes.
 * With `whole`, `dsql` is the entire step, as rebuilding a table needs.
 */
export type Step = string | { sql: string; dsql: readonly DsqlStatement[]; whole?: boolean };

export const stepSql = (s: Step) => (typeof s === 'string' ? s : s.sql);

/** All database access goes through this. */
export interface Store {
  get<T = Record<string, unknown>>(sql: string, ...params: Param[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: Param[]): Promise<T[]>;
  run(sql: string, ...params: Param[]): Promise<{ changes: number }>;
  /**
   * Runs `work` atomically. Nested calls join the outer transaction. After a conflict
   * `work` runs again, so keep it to database work and put the rest in `afterCommit`.
   */
  tx<T>(work: () => T | Promise<T>): Promise<T>;
  /**
   * Runs `fn` once the outermost transaction commits, before `tx` resolves. Outside a
   * transaction it runs at once. Failures are logged.
   */
  afterCommit(fn: () => unknown): void;
  /** Of two transactions guarding the same key, one conflicts and runs again. */
  guard(key: string): Promise<void>;
  /** Applies the steps of `scope` not yet applied. Steps are append-only. */
  migrate(scope: string, steps: readonly Step[]): Promise<void>;
  /** Waits for open transactions, then closes. */
  close(): Promise<void>;
}

export interface Result {
  rows: Record<string, unknown>[];
  changes: number;
}

/** One connection's statements. Errors are `StoreError`s where a kind fits. */
export interface Session {
  query(sql: string, params: Value[], rows: boolean): Promise<Result>;
}

export interface Transaction extends Session {
  /** Throws `unknown` when the outcome can't be told. */
  commit(): Promise<void>;
  rollback(): Promise<void>;
  guard(key: string): Promise<void>;
}

/** What a database implements to sit under `Store`. */
export interface Adapter extends Session {
  /** True when transactions can overlap and statements can run beside them. */
  readonly concurrent: boolean;
  begin(o?: { readOnly?: boolean }): Promise<Transaction>;
  migrate(scope: string, steps: readonly Step[]): Promise<void>;
  /** Migrates several scopes together where that is faster. Call `migrateAll()` in `migrate.ts`. */
  migrateAll?(
    scopes: readonly { scope: string; steps: readonly Step[] }[],
    o?: MigrateOptions,
  ): Promise<void>;
  close(): Promise<void>;
}

export interface MigrateOptions {
  /** Told before each scope with steps to apply. */
  starting?: (scope: string) => void;
  /** Told before the wait for the index builds left at the end. */
  waiting?: (builds: number) => void;
}

export interface StoreOptions {
  /** `false` lets transactions overlap where the adapter can. For testing guards. */
  queue?: boolean;
  /** Fails the first attempt of every transaction with a conflict. */
  conflicts?: boolean;
  /** Refuses SQL that only SQLite accepts. */
  portable?: boolean;
  /** Statements left out of `portable`, and transactions holding one out of `conflicts`. */
  exempt?: (sql: string) => boolean;
  /** Called for every statement sent. */
  onQuery?: (sql: string) => void;
  retryMs?: number;
}

interface Open {
  tx: Transaction;
  open: boolean;
  after: (() => unknown)[];
  /** A failure that dooms the transaction, even if the body swallowed it. */
  failed?: unknown;
  exempt?: boolean;
}

const contexts = new WeakMap<Store, () => boolean>();

/** True inside a transaction of `store`. */
export const inTransaction = (store: Store) => contexts.get(store)?.() ?? false;

export const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Runs `fn` until it succeeds or fails in a way retrying won't fix. */
export async function retrying<T>(
  fn: (attempt: number) => Promise<T>,
  base: number = BUDGET.db.retryMs,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      if (!retryable(e) || attempt >= BUDGET.db.retries) throw e;
      if (base) await pause(base * 2 ** attempt * (0.5 + Math.random()));
    }
  }
}

/** Lets one holder in at a time, in order. */
function turnstile() {
  let held = false;
  const waiting: (() => void)[] = [];
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else held = false;
  };
  return {
    take(): Promise<() => void> {
      if (!held) {
        held = true;
        return Promise.resolve(release);
      }
      if (waiting.length >= BUDGET.db.waiting)
        return Promise.reject(
          new StoreError('unavailable', 'Too many callers wait for the database'),
        );
      return new Promise((resolve, reject) => {
        const go = () => {
          clearTimeout(timer);
          resolve(release);
        };
        const timer = setTimeout(() => {
          waiting.splice(waiting.indexOf(go), 1);
          reject(new StoreError('unavailable', 'Waited too long for a transaction to finish'));
        }, BUDGET.db.queueMs);
        timer.unref();
        waiting.push(go);
      });
    },
  };
}

export function createStore(adapter: Adapter, o: StoreOptions = {}): Store {
  const als = new AsyncLocalStorage<Open>();
  const gate = turnstile();
  const queued = o.queue !== false || !adapter.concurrent;
  const retryMs = o.retryMs ?? (o.conflicts ? 0 : BUDGET.db.retryMs);
  const running = new Set<Promise<unknown>>();
  const checked = new Set<string>();
  let closed = false;

  const current = () => {
    const c = als.getStore();
    return c?.open ? c : undefined;
  };

  const send = async (s: Session, sql: string, params: Value[], rows: boolean) => {
    o.onQuery?.(sql);
    return s.query(sql, params, rows);
  };

  const alone = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (closed) throw new Error('The store is closed');
    if (!queued) {
      const p = fn();
      running.add(p);
      try {
        return await p;
      } finally {
        running.delete(p);
      }
    }
    const release = await gate.take();
    try {
      return await fn();
    } finally {
      release();
    }
  };

  const query = async (sql: string, given: Param[], rows: boolean): Promise<Result> => {
    const exempt = o.exempt?.(sql) ?? false;
    if (o.portable && !exempt && !checked.has(sql)) {
      const found = unportable(sql);
      if (found.length) throw new Error(`SQL isn't portable (${found.join('; ')}): ${sql}`);
      if (checked.size >= BUDGET.db.statements) checked.clear();
      checked.add(sql);
    }
    const b = bind<Value>(sql, given);
    const c = current();
    if (c) {
      if (exempt) c.exempt = true;
      try {
        return await send(c.tx, b.sql, b.params, rows);
      } catch (e) {
        if (isStoreError(e, 'conflict', 'unavailable', 'limit')) c.failed ??= e;
        throw e;
      }
    }
    if (closed) throw new Error('The store is closed');
    const once = () => retrying(() => send(adapter, b.sql, b.params, rows), retryMs);
    return adapter.concurrent ? once() : alone(once);
  };

  const effect = async (fn: () => unknown) => {
    try {
      await als.exit(fn);
    } catch (e) {
      console.error(e);
    }
  };

  const attempt = async <T>(work: () => T | Promise<T>, n: number) => {
    const c: Open = { tx: await adapter.begin(), open: true, after: [] };
    let out: T;
    try {
      out = await als.run(c, work);
      c.open = false;
      if (c.failed) throw c.failed;
      if (o.conflicts && n === 0 && !c.exempt) throw new StoreError('conflict', 'Forced conflict');
    } catch (e) {
      c.open = false;
      await c.tx.rollback().catch(() => {});
      throw c.failed ?? e;
    }
    await c.tx.commit();
    return { out, after: c.after };
  };

  const store: Store = {
    get: async <T>(sql: string, ...p: Param[]) => (await query(sql, p, true)).rows[0] as T,
    all: async <T>(sql: string, ...p: Param[]) => (await query(sql, p, true)).rows as T[],
    run: async (sql, ...p) => ({ changes: (await query(sql, p, false)).changes }),
    async tx(work) {
      if (current()) return work();
      const { out, after } = await alone(() => retrying((n) => attempt(work, n), retryMs));
      for (const fn of after) await effect(fn);
      return out;
    },
    afterCommit(fn) {
      const c = current();
      if (c) c.after.push(fn);
      else void effect(fn);
    },
    async guard(key) {
      const c = current();
      if (!c) throw new Error('guard() belongs inside a transaction');
      o.onQuery?.('guard');
      try {
        await c.tx.guard(key);
      } catch (e) {
        if (retryable(e)) c.failed ??= e;
        throw e;
      }
    },
    async migrate(scope, steps) {
      if (current()) throw new Error('migrate() belongs outside a transaction');
      await alone(() => adapter.migrate(scope, steps));
    },
    async close() {
      if (closed) return;
      closed = true;
      await Promise.allSettled([...running]);
      const release = await gate.take();
      try {
        await adapter.close();
      } finally {
        release();
      }
    },
  };
  contexts.set(store, () => !!current());
  return store;
}

/** Splits rows into groups that fit one statement. */
export function chunks<R extends Record<string, Value>>(rows: readonly R[], width: number): R[][] {
  const most = Math.max(1, Math.min(BUDGET.db.batchRows, Math.floor(BUDGET.db.params / width)));
  const out: R[][] = [];
  let cur: R[] = [];
  let size = 0;
  for (const r of rows) {
    let b = 0;
    for (const k in r) b += bytes(r[k]);
    if (cur.length && (cur.length >= most || size + b > BUDGET.db.batchBytes)) {
      out.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(r);
    size += b;
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Inserts rows that share their columns, many to a statement. `ignore` skips rows
 * whose key exists. Inside a transaction all of it counts toward that transaction's
 * limits; outside one, each statement stands alone.
 */
export async function insertRows(
  store: Store,
  table: string,
  rows: readonly Record<string, Value>[],
  o: { ignore?: boolean } = {},
): Promise<{ changes: number }> {
  if (!rows.length) return { changes: 0 };
  const cols = Object.keys(rows[0]).map(ident);
  const one = `(${cols.map(() => '?').join(', ')})`;
  let changes = 0;
  for (const part of chunks(rows, cols.length)) {
    const params: Value[] = [];
    for (const r of part)
      for (const c of cols) {
        if (r[c] === undefined) throw new Error(`A row for ${table} lacks ${c}`);
        params.push(r[c]);
      }
    const sql = `INSERT INTO ${ident(table)} (${cols.join(', ')}) VALUES ${part.map(() => one).join(', ')}${o.ignore ? ' ON CONFLICT DO NOTHING' : ''}`;
    changes += (await store.run(sql, ...params)).changes;
  }
  return { changes };
}

/**
 * Repeats `batch`, each call in its own transaction, until it handles fewer than
 * `limit` rows. Returns the total. Lower `size` when each row cascades to others.
 */
export async function inBatches(
  store: Store,
  batch: (limit: number) => Promise<number>,
  o: { size?: number } = {},
): Promise<number> {
  if (inTransaction(store)) throw new Error('inBatches() belongs outside a transaction');
  const size = o.size ?? BUDGET.db.batchRows;
  let total = 0;
  for (;;) {
    const n = await store.tx(() => batch(size));
    total += n;
    if (n < size) return total;
  }
}
