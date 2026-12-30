import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import { BUDGET } from './config';
import { evict, type FileBody, fileBody } from './http';

type Param = SQLInputValue;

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

/** Immutable, content-addressed files for bundles and icons. */
export interface Blobs {
  put(data: string | Uint8Array): Promise<string>;
  get(hash: string): Promise<Buffer | null>;
  /** The same blob as a streamed response body. */
  file(hash: string): Promise<FileBody | null>;
  /** Removes a blob. The caller makes sure nothing else refers to it. */
  delete(hash: string): Promise<void>;
}

const isBlob = (hash: string) => /^[0-9a-f]{64}$/.test(hash);

export function openBlobs(dir: string): Blobs {
  const path = (hash: string) => join(dir, hash.slice(0, 2), hash);
  return {
    async put(data) {
      const hash = createHash('sha256').update(data).digest('hex');
      const file = path(hash);
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
      await writeFile(tmp, data);
      await rename(tmp, file);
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
      await rm(path(hash), { force: true });
    },
  };
}
