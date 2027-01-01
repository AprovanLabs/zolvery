// Opens the storage the environment selects and keeps local and remote data apart.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUDGET } from '../config';
import { JOURNAL_FILE, type Journal, type Mirror, mirrorJournal, openJournal } from '../journal';
import { diskStorage, PREVIEW_DIR, type Storage, s3ConfigOf, storageAt } from '../storage';
import { type S3Config, s3Client } from '../storage/s3';
import { DB_FILE, SWAPPING, WORK_DIR } from '../store';
import { interrupted } from './copy';
import { dbConfig } from './dsql';
import { type PostgresAdapter, type PostgresOptions, postgresAdapter } from './postgres';
import type { Scope } from './schema';
import { newer, openSqliteStore } from './sqlite';
import { createStore, type Step, type Store } from './store';

/**
 * Turns on remote storage in the server and in `zolvery-backup`. Hosts take a
 * working `migrate` to mean that this release can move to remote storage, so
 * leave it off until every feature runs on Aurora DSQL. While off, `migrate`
 * exits 2 and the server ignores `ZOLVERY_DB`.
 */
export const REMOTE: boolean = false;

/** Present in `DATA_DIR` while data lives in remote storage. */
export const MARKER = 'storage.json';
/** The journal's mirror in S3. */
export const MIRROR_KEY = `journal/${JOURNAL_FILE}`;

export type RemoteDb = PostgresOptions & {
  /** Stands in for the connection in tests. */
  open?: (o: PostgresOptions) => PostgresAdapter;
};

/** Where data lives. Null means inside `DATA_DIR`. */
export interface Placement {
  db: RemoteDb | null;
  files: S3Config | null;
}

export function placementOf(env: NodeJS.ProcessEnv): Placement {
  const db = dbConfig(env);
  return {
    db: db.kind === 'dsql' ? { flavor: 'dsql', schema: db.schema, dsql: db } : null,
    files: s3ConfigOf(env),
  };
}

const LOCAL: Placement = { db: null, files: null };

/** Where the server's data lives. While `REMOTE` is off, that is `DATA_DIR`. */
export const serverPlacement = (env: NodeJS.ProcessEnv, on = REMOTE): Placement =>
  on ? placementOf(env) : LOCAL;

const adapterOf = (o: RemoteDb) => (o.open ?? postgresAdapter)(o);

export const isRemote = (p: Placement) => !!(p.db || p.files);

/** The migrations of features, given in the order the server sets them up. */
export const scopesOf = (features: readonly { name: string; migrations?: readonly Step[] }[]) =>
  features.flatMap((f): Scope[] =>
    f.migrations?.length ? [{ scope: f.name, steps: f.migrations }] : [],
  );

interface Marker {
  db: 'sqlite' | 'dsql';
  storage: 'local' | 's3';
  since: string;
}

export function readMarker(dataDir: string): Marker | null {
  const file = join(dataDir, MARKER);
  if (!existsSync(file)) return null;
  try {
    const m = JSON.parse(readFileSync(file, 'utf8'));
    if (['sqlite', 'dsql'].includes(m?.db) && ['local', 's3'].includes(m?.storage)) return m;
  } catch {}
  // An unreadable marker still says that data lives elsewhere.
  return { db: 'dsql', storage: 's3', since: '' };
}

export function writeMarker(dataDir: string, p: Placement) {
  const m: Marker = {
    db: p.db ? 'dsql' : 'sqlite',
    storage: p.files ? 's3' : 'local',
    since: new Date().toISOString(),
  };
  const part = join(dataDir, WORK_DIR, MARKER);
  mkdirSync(join(dataDir, WORK_DIR), { recursive: true });
  writeFileSync(part, `${JSON.stringify(m, null, 1)}\n`, { mode: 0o600, flush: true });
  renameSync(part, join(dataDir, MARKER));
}

const MOVE = 'Move data between local and remote storage with zolvery-backup restore --yes.';

/**
 * Throws when `p` disagrees with what `dataDir` holds: remote data recorded there
 * that `p` would look for locally, or local data that `p` would pass over.
 */
export async function checkPlacement(dataDir: string, p: Placement) {
  const m = readMarker(dataDir);
  if (m) {
    const lost = [
      ...(m.db === 'dsql' && !p.db ? ['ZOLVERY_DB=dsql'] : []),
      ...(m.storage === 's3' && !p.files ? ['ZOLVERY_STORAGE=s3'] : []),
    ];
    if (lost.length || !isRemote(p))
      throw new Error(
        `The data of ${dataDir} lives in remote storage (${MARKER}). Set ${lost.join(' and ') || 'the remote storage settings'}. ${MOVE}`,
      );
    if ((p.db && m.db !== 'dsql') || (p.files && m.storage !== 's3'))
      throw new Error(`${MARKER} in ${dataDir} records other storage than these settings. ${MOVE}`);
    return;
  }
  if (!isRemote(p)) return;
  if (existsSync(join(dataDir, DB_FILE)))
    throw new Error(
      `${dataDir} holds a local database. Back it up with local settings, then run zolvery-backup restore --yes with these.`,
    );
  if (p.files)
    for await (const b of diskStorage(dataDir).list())
      if (b.folder !== PREVIEW_DIR)
        throw new Error(
          `${dataDir} holds local files in ${b.folder}/. Back them up with local settings, then run zolvery-backup restore --yes with these.`,
        );
}

export function checkSwapped(dataDir: string) {
  if (existsSync(join(dataDir, WORK_DIR, SWAPPING)))
    throw new Error('A restore was interrupted. Run the restore again.');
}

export function s3Mirror(c: S3Config): Mirror & { close(): void } {
  const s3 = s3Client(c);
  return {
    read: () => s3.get(MIRROR_KEY, BUDGET.journalBytes),
    write: (data) => (data ? s3.put(MIRROR_KEY, data) : s3.delete(MIRROR_KEY)),
    close: s3.close,
  };
}

/** Connections to the remote parts of a placement. */
export function connect(dataDir: string, p: Placement, migrations: 'apply' | 'verify' = 'apply') {
  const db: PostgresAdapter | null = p.db
    ? adapterOf({ connections: BUDGET.db.copyConnections, ...p.db, migrations })
    : null;
  const files: Storage | null = p.files ? storageAt(p.files, dataDir) : null;
  const mirror = p.files ? s3Mirror(p.files) : null;
  return {
    db,
    files,
    mirror,
    async close() {
      files?.close();
      mirror?.close();
      await db?.close();
    },
  };
}

/** Throws unless the remote database is ready for a server built with `scopes`. */
export async function verifyRemote(a: PostgresAdapter, scopes: readonly Scope[]) {
  if (!(await a.initialized()))
    throw new Error(
      'The remote database has no schema. Run zolvery-backup migrate --yes, or restore a backup.',
    );
  if (await interrupted(a)) throw new Error('A restore was interrupted. Run the restore again.');
  const known = new Set(scopes.map((s) => s.scope));
  for (const p of await a.pending(scopes)) {
    if (!known.has(p.scope) && !p.applied) continue;
    if (p.applied > p.wanted) throw newer(p.scope);
    throw new Error(
      `The database schema is behind this build (${p.scope}: ${p.applied} of ${p.wanted} steps). Run zolvery-backup migrate --yes.`,
    );
  }
}

export interface Opened {
  store: Store;
  /** Merged with its mirror. `openJournal(dataDir)` elsewhere shares that mirror. */
  journal: Journal;
  /** Closes the store and the mirror. */
  close(): Promise<void>;
}

/**
 * Opens the database and journal for the server. Call it holding `claimData()`.
 * SQLite migrates as features ask. A remote database must already be at `scopes`.
 */
export async function openData(
  dataDir: string,
  p: Placement,
  scopes: readonly Scope[],
): Promise<Opened> {
  checkSwapped(dataDir);
  await checkPlacement(dataDir, p);
  const mirror = p.files ? s3Mirror(p.files) : null;
  let store: Store | null = null;
  let detach = () => {};
  try {
    if (p.db) {
      const a = adapterOf({ ...p.db, migrations: 'verify' });
      store = createStore(a);
      await verifyRemote(a, scopes);
    } else if (p.files && !readMarker(dataDir))
      // Starting on an empty database would sweep away the files in S3.
      throw new Error(
        `${dataDir} has no database for the files in S3. Run zolvery-backup migrate --yes, or restore a backup.`,
      );
    if (mirror) detach = await mirrorJournal(dataDir, mirror);
    // A replacement host starts with an empty volume.
    if (isRemote(p) && !readMarker(dataDir)) writeMarker(dataDir, p);
    const opened = store ?? openSqliteStore(join(dataDir, DB_FILE));
    return {
      store: opened,
      journal: openJournal(dataDir),
      async close() {
        detach();
        mirror?.close();
        await opened.close();
      },
    };
  } catch (e) {
    detach();
    mirror?.close();
    await store?.close();
    throw e;
  }
}
