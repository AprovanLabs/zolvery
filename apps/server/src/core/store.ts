import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export { isStoreError, StoreError, type StoreErrorKind } from './db/errors';
export type { Param, Value } from './db/sql';
export { openSqliteStore as openStore } from './db/sqlite';
export {
  chunks,
  type DsqlStatement,
  inBatches,
  insertRows,
  inTransaction,
  type Step,
  type Store,
  stepSql,
} from './db/store';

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
