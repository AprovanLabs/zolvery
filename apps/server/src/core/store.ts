import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { BUDGET } from './config';
import { evict, type FileBody, fileBody } from './http';

type Param = SQLInputValue;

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
  migrate(scope: string, steps: readonly string[]): void;
  close(): void;
}

export function openStore(file: string): Store {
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
      if (cache.size > 200) cache.clear();
      s = db.prepare(sql);
      cache.set(sql, s);
    }
    return s;
  };
  let depth = 0;

  const store: Store = {
    get: <T>(sql: string, ...p: Param[]) => prep(sql).get(...p) as T | undefined,
    all: <T>(sql: string, ...p: Param[]) => prep(sql).all(...p) as T[],
    run: (sql, ...p) => ({ changes: Number(prep(sql).run(...p).changes) }),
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
    migrate(scope, steps) {
      store.tx(() => {
        const done =
          store.get<{ applied: number }>('SELECT applied FROM migrations WHERE scope = ?', scope)
            ?.applied ?? 0;
        if (done > steps.length) throw new Error(`Database is newer than this build (${scope})`);
        for (const step of steps.slice(done)) db.exec(step);
        store.run(
          'INSERT INTO migrations VALUES (?, ?) ON CONFLICT(scope) DO UPDATE SET applied = excluded.applied',
          scope,
          steps.length,
        );
      });
    },
    close: () => db.close(),
  };
  return store;
}

/**
 * Immutable, content-addressed files for bundles and icons, in a folder directly
 * inside `DATA_DIR`. Store a blob before the database refers to it, and drop the
 * reference before deleting it, so that backups stay consistent.
 */
export interface Blobs {
  put(data: string | Uint8Array): Promise<string>;
  get(hash: string): Promise<Buffer | null>;
  /** The same blob as a streamed response body. */
  file(hash: string): Promise<FileBody | null>;
  /** Removes a blob, after any running backup. The caller makes sure nothing else refers to it. */
  delete(hash: string): Promise<void>;
}

const isBlob = (hash: string) => /^[0-9a-f]{64}$/.test(hash);

/** True for the name of a blob still being written. */
export const isPartialBlob = (name: string) => /^[0-9a-f]{64}\.\d+\.[0-9a-z]*$/.test(name);

export function openBlobs(dir: string, retryMs = 2000): Blobs {
  const path = (hash: string) => join(dir, hash.slice(0, 2), hash);
  const remove = (hash: string) => rmSync(path(hash), { force: true });
  // Removals waiting for a backup to finish.
  const waiting = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  const flush = () => {
    timer = undefined;
    const release = lockData(dirname(dir), 'backup');
    if (!release) {
      timer = setTimeout(() => {
        try {
          flush();
        } catch (e) {
          console.error(e);
        }
      }, retryMs).unref();
      return;
    }
    try {
      for (const hash of waiting) {
        remove(hash);
        waiting.delete(hash);
      }
    } finally {
      release();
    }
  };
  return {
    async put(data) {
      const hash = createHash('sha256').update(data).digest('hex');
      const file = path(hash);
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
      await writeFile(tmp, data);
      await rename(tmp, file);
      waiting.delete(hash);
      return hash;
    },
    async get(hash) {
      return isBlob(hash) ? readFile(path(hash)).catch(() => null) : null;
    },
    async file(hash) {
      return isBlob(hash) ? fileBody(path(hash)) : null;
    },
    async delete(hash) {
      if (!isBlob(hash)) return;
      evict(path(hash));
      waiting.add(hash);
      if (!timer) flush();
    },
  };
}
