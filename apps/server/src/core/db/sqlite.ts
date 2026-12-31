import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { BUDGET } from '../config';
import { StoreError } from './errors';
import { bytes, isRead, type Value } from './sql';
import {
  type Adapter,
  createStore,
  type Result,
  type Step,
  type StoreOptions,
  stepSql,
} from './store';

export const newer = (scope: string) => new Error(`Database is newer than this build (${scope})`);

/** Opens a SQLite file the way the server uses it. */
export function openSqlite(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    PRAGMA cache_size = -${BUDGET.sqliteCacheKb};
    PRAGMA mmap_size = 0;
    CREATE TABLE IF NOT EXISTS migrations (scope TEXT PRIMARY KEY, applied INTEGER NOT NULL);
  `);
  const cache = new Map<string, StatementSync>();
  const prep = (sql: string) => {
    let s = cache.get(sql);
    if (!s) {
      if (cache.size > BUDGET.db.statements) cache.clear();
      s = db.prepare(sql);
      cache.set(sql, s);
    }
    return s;
  };
  /** Call inside a transaction. */
  const migrate = (scope: string, steps: readonly Step[]) => {
    const done =
      (prep('SELECT applied FROM migrations WHERE scope = ?').get(scope)?.applied as number) ?? 0;
    if (done > steps.length) throw newer(scope);
    for (const step of steps.slice(done)) db.exec(stepSql(step));
    prep(
      'INSERT INTO migrations VALUES (?, ?) ON CONFLICT(scope) DO UPDATE SET applied = excluded.applied',
    ).run(scope, steps.length);
  };
  return { db, prep, migrate };
}

function classify(e: unknown): unknown {
  if (e instanceof StoreError) return e;
  const code = ((e as { errcode?: number }).errcode ?? 0) & 0xff;
  const message = (e as Error).message;
  if (code === 19) return new StoreError('constraint', message, e);
  if (code === 18) return new StoreError('limit', message, e);
  if (code === 5 || code === 6) return new StoreError('unavailable', message, e);
  return e;
}

export interface SqliteOptions {
  /** Refuses what Aurora DSQL would refuse as too large. For tests. */
  limits?: boolean;
  /** Statements left out of `limits`. */
  exempt?: (sql: string) => boolean;
}

export function sqliteAdapter(file: string, o: SqliteOptions = {}): Adapter {
  const { db, prep, migrate } = openSqlite(file);
  const total = () => Number(prep('SELECT total_changes() AS n').get()!.n);
  let used = { rows: 0, bytes: 0 };

  const exec = (sql: string, params: Value[], rows: boolean): Result => {
    const s = prep(sql);
    if (!rows) return { rows: [], changes: Number(s.run(...params).changes) };
    const out = s.all(...params) as Record<string, unknown>[];
    return { rows: out, changes: 0 };
  };

  const limited = (sql: string, params: Value[], rows: boolean): Result => {
    if (isRead(sql) || o.exempt?.(sql)) return exec(sql, params, rows);
    for (const p of params) {
      const b = bytes(p);
      if (b > BUDGET.db.valueBytes)
        throw new StoreError('limit', `A value of ${b} bytes is over the limit`);
      used.bytes += b;
    }
    if (used.bytes > BUDGET.db.txBytes)
      throw new StoreError('limit', 'The transaction writes too many bytes');
    const before = total();
    const r = exec(sql, params, rows);
    used.rows += total() - before;
    if (used.rows > BUDGET.db.txRows)
      throw new StoreError('limit', `The transaction changes more than ${BUDGET.db.txRows} rows`);
    return r;
  };

  const guard = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (e) {
      throw classify(e);
    }
  };
  const undo = () => {
    if (db.isTransaction) db.exec('ROLLBACK');
  };
  const atomic = <T>(fn: () => T): T =>
    guard(() => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = fn();
        db.exec('COMMIT');
        return out;
      } catch (e) {
        undo();
        throw e;
      }
    });
  const query = (sql: string, params: Value[], rows: boolean) =>
    guard(() => (o.limits ? limited(sql, params, rows) : exec(sql, params, rows)));

  return {
    concurrent: false,
    async query(sql, params, rows) {
      if (!o.limits || isRead(sql)) return guard(() => exec(sql, params, rows));
      used = { rows: 0, bytes: 0 };
      return atomic(() => limited(sql, params, rows));
    },
    async begin() {
      guard(() => db.exec('BEGIN IMMEDIATE'));
      used = { rows: 0, bytes: 0 };
      return {
        query: async (sql, params, rows) => query(sql, params, rows),
        async commit() {
          try {
            guard(() => db.exec('COMMIT'));
          } catch (e) {
            undo();
            throw e;
          }
        },
        rollback: async () => undo(),
        // Transactions here never overlap.
        guard: async () => {},
      };
    },
    migrate: async (scope, steps) => atomic(() => migrate(scope, steps)),
    close: async () => db.close(),
  };
}

export const openSqliteStore = (file: string, o: SqliteOptions & StoreOptions = {}) =>
  createStore(sqliteAdapter(file, o), o);
