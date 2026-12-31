import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { bind } from './db/sql';
import { openSqlite } from './db/sqlite';
import type { Step } from './db/store';

export { isStoreError, StoreError, type StoreErrorKind } from './db/errors';
export type { Value } from './db/sql';
export {
  type DsqlStatement,
  inBatches,
  insertRows,
  type Step,
  type Store as AsyncStore,
  stepSql,
} from './db/store';

type Param = SQLInputValue | readonly (string | number)[];

/** The database inside `DATA_DIR`. */
export const DB_FILE = 'zolvery.db';
/** Locks and staging inside `DATA_DIR`, left out of backups. */
export const WORK_DIR = '.backup';
/** Present while a restore is replacing the data. */
export const SWAPPING = 'swapping';

/**
 * Takes a lock shared by every process using `dataDir`, or returns null when another
 * holds it. `server` is held while the server runs or data is restored. `backup` is
 * held while a backup is read, and keeps stored files from being removed.
 * The system releases the lock when the process ends.
 */
export function lockData(
  dataDir: string,
  name: 'server' | 'backup',
  timeout = 0,
): (() => void) | null {
  const dir = join(dataDir, WORK_DIR);
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, `${name}.lock`), { timeout });
  try {
    db.exec('BEGIN EXCLUSIVE');
  } catch (e) {
    db.close();
    // SQLITE_BUSY or SQLITE_LOCKED.
    if ([5, 6].includes(((e as { errcode?: number }).errcode ?? 0) & 0xff)) return null;
    throw e;
  }
  return () => db.close();
}

/** Claims `dataDir` for one running server. */
export function claimData(dataDir: string): () => void {
  const release = lockData(dataDir, 'server');
  if (!release) throw new Error(`${dataDir} is in use by another server or a restore`);
  if (existsSync(join(dataDir, WORK_DIR, SWAPPING))) {
    release();
    throw new Error(`A restore of ${dataDir} was interrupted. Run the restore again.`);
  }
  return release;
}

/** All database access goes through this. */
export interface Store {
  get<T = Record<string, unknown>>(sql: string, ...params: Param[]): T | undefined;
  all<T = Record<string, unknown>>(sql: string, ...params: Param[]): T[];
  run(sql: string, ...params: Param[]): { changes: number };
  /** Runs `work` atomically. Nested calls join the outer transaction. */
  tx<T>(work: () => T): T;
  /** Applies the steps of `scope` not yet applied. Steps are append-only. */
  migrate(scope: string, steps: readonly Step[]): void;
  afterCommit(fn: () => unknown): void;
  close(): void;
}

export function openStore(file: string): Store {
  const { db, prep, migrate } = openSqlite(file);
  let depth = 0;

  const store: Store = {
    get: <T>(sql: string, ...p: Param[]) => {
      const b = bind<SQLInputValue>(sql, p);
      return prep(b.sql).get(...b.params) as T | undefined;
    },
    all: <T>(sql: string, ...p: Param[]) => {
      const b = bind<SQLInputValue>(sql, p);
      return prep(b.sql).all(...b.params) as T[];
    },
    run: (sql, ...p) => {
      const b = bind<SQLInputValue>(sql, p);
      return { changes: Number(prep(b.sql).run(...b.params).changes) };
    },
    tx(work) {
      if (depth) return work();
      db.exec('BEGIN IMMEDIATE');
      depth++;
      try {
        const out = work();
        if (out instanceof Promise) throw new Error('Transactions must be synchronous');
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
    migrate: (scope, steps) => store.tx(() => migrate(scope, steps)),
    afterCommit: (fn) => void fn(),
    close: () => db.close(),
  };
  return store;
}
