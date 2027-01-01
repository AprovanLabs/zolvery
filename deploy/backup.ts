// Backs up and restores everything in DATA_DIR as one .tar.gz stream.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable, type Writable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { BUDGET } from '../apps/server/src/core/config';
import {
  checkRemote,
  copyInto,
  copyOut,
  dropTables,
  interrupted,
  markInterrupted,
  needsRebuild,
  stageSqlite,
} from '../apps/server/src/core/db/copy';
import { migrateAll } from '../apps/server/src/core/db/migrate';
import type { PostgresAdapter } from '../apps/server/src/core/db/postgres';
import {
  checkPlacement,
  checkSwapped,
  connect,
  isRemote,
  MARKER,
  type Placement,
  readMarker,
  writeMarker,
} from '../apps/server/src/core/db/remote';
import type { Scope } from '../apps/server/src/core/db/schema';
import {
  carryJournal,
  JOURNAL_FILE,
  JOURNAL_PART,
  journalCopy,
  syncJournal,
} from '../apps/server/src/core/journal';
import {
  blobPath,
  diskStorage,
  isPartialBlob,
  PREVIEW_DIR,
  parsePath,
  type Storage,
  type Stored,
} from '../apps/server/src/core/storage';
import { copyBlobs } from '../apps/server/src/core/storage/copy';
import { DB_FILE, lockData, SWAPPING, WORK_DIR } from '../apps/server/src/core/store';
import { end, entry, readTar } from './tar';

const MANIFEST = 'manifest.json';
const PREFIX = 'data/';
const FORMAT = 1;
const MANIFEST_BYTES = 64 * 1024 * 1024;

export interface Manifest {
  format: number;
  created: string;
  /** Applied migrations per feature. */
  migrations: Record<string, number>;
  /** SHA-256 of every file, by path inside DATA_DIR. */
  files: Record<string, string>;
}

/** Remote storage to back up or restore, and the migrations of this build. */
export interface Remote {
  placement: Placement;
  scopes: readonly Scope[];
  /** Told of slow progress. */
  say?: (s: string) => void;
  /** Lets a restore drop and rebuild a remote schema newer than `scopes`. */
  rebuild?: boolean;
}
const LOCAL: Placement = { db: null, files: null };
const remoteOf = (r?: Remote | null) => (r && isRemote(r.placement) ? r : null);

const isSidecar = (name: string) => ['-wal', '-shm', '-journal'].some((s) => name === DB_FILE + s);

function lock(dataDir: string, name: 'server' | 'backup', busy: string) {
  // Removals of stored files hold the backup lock for an instant.
  const release = lockData(dataDir, name, 2000);
  if (!release) throw new Error(busy);
  return release;
}
const BUSY = 'Another backup or restore is running';

/** Checks a database file and returns its migrations. */
function inspect(file: string): Record<string, number> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const { integrity_check } = db.prepare('PRAGMA integrity_check').get() as {
      integrity_check: string;
    };
    if (integrity_check !== 'ok') throw new Error(`The database is damaged: ${integrity_check}`);
    const rows = db.prepare('SELECT scope, applied FROM migrations ORDER BY scope').all() as {
      scope: string;
      applied: number;
    }[];
    return Object.fromEntries(rows.map((r) => [r.scope, r.applied]));
  } finally {
    db.close();
  }
}

async function* walk(root: string, rel = ''): AsyncGenerator<string> {
  const list = await readdir(join(root, rel), { withFileTypes: true }).catch((e) => {
    if (e.code === 'ENOENT' && rel) return [];
    throw e;
  });
  list.sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const d of list) {
    const path = rel ? `${rel}/${d.name}` : d.name;
    if (
      !rel &&
      ([WORK_DIR, DB_FILE, PREVIEW_DIR, JOURNAL_FILE, JOURNAL_PART, MARKER].includes(d.name) ||
        isSidecar(d.name))
    )
      continue;
    if (d.isDirectory()) yield* walk(root, path);
    else if (d.isFile()) {
      if (!isPartialBlob(d.name)) yield path;
    } else throw new Error(`Can't back up ${path}: it is not a plain file`);
  }
}

async function* hashed(body: AsyncIterable<Buffer>, done: (sha: string) => void) {
  const h = createHash('sha256');
  for await (const c of body) {
    h.update(c);
    yield c;
  }
  done(h.digest('hex'));
}

/** Stored files of remote storage, a few fetched ahead. */
async function* fetched(files: Storage): AsyncGenerator<{ b: Stored; data: Buffer }> {
  const fetch = async (b: Stored) => {
    const body = await files.open(b.folder, b.hash);
    // Only a removal that began before the backup took the lock leaves one missing.
    return body && { b, data: await buffer(body) };
  };
  let group: Promise<{ b: Stored; data: Buffer } | null>[] = [];
  const settle = async () => {
    const got = await Promise.all(group);
    group = [];
    return got.filter((g) => !!g);
  };
  try {
    for await (const b of files.list()) {
      if (b.folder === PREVIEW_DIR) continue;
      const one = fetch(b);
      one.catch(() => {});
      group.push(one);
      if (group.length >= BUDGET.s3.calls / 2) yield* await settle();
    }
    yield* await settle();
  } finally {
    await Promise.allSettled(group);
  }
}

/**
 * Writes a consistent copy of `dataDir`, or of the remote storage given, while the
 * server keeps running. Stored files stay in place from before the database
 * snapshot until the copy is done.
 */
export async function createBackup(
  dataDir: string,
  out: Writable,
  remote?: Remote | null,
): Promise<Manifest> {
  const r = remoteOf(remote);
  const live = join(dataDir, DB_FILE);
  if (!r?.placement.db && !existsSync(live)) {
    if (!existsSync(join(dataDir, WORK_DIR, SWAPPING)) && readMarker(dataDir))
      await checkPlacement(dataDir, r?.placement ?? LOCAL);
    throw new Error(`There is no database in ${dataDir}`);
  }
  const release = lock(dataDir, 'backup', BUSY);
  const work = join(dataDir, WORK_DIR);
  const copy = join(work, 'snapshot.db');
  const conn = r ? connect(dataDir, r.placement) : null;
  try {
    checkSwapped(dataDir);
    await checkPlacement(dataDir, r?.placement ?? LOCAL);
    await rm(copy, { force: true });
    if (conn?.db) await copyOut(conn.db, copy, r!.scopes);
    else {
      const db = new DatabaseSync(live, { timeout: 10_000 });
      try {
        db.exec('PRAGMA cache_size = -4096; PRAGMA temp_store = FILE;');
        db.prepare('VACUUM INTO ?').run(copy);
      } finally {
        db.close();
      }
    }
    const manifest: Manifest = {
      format: FORMAT,
      created: new Date().toISOString(),
      migrations: inspect(copy),
      files: {},
    };
    async function* add(name: string, file: string) {
      const s = await lstat(file).catch((e) => {
        if (e.code === 'ENOENT') return null;
        throw e;
      });
      if (!s) return;
      const body = hashed(createReadStream(file), (sha) => {
        manifest.files[name] = sha;
      });
      yield* entry(PREFIX + name, s.size, body, s.mtimeMs);
    }
    async function* archive() {
      yield* add(DB_FILE, copy);
      // Read whole and after the snapshot, since the server may append to it meanwhile.
      const journal = journalCopy(dataDir, await conn?.mirror?.read());
      if (journal) {
        yield* entry(
          PREFIX + JOURNAL_FILE,
          journal.length,
          hashed(Readable.from([journal]), (sha) => {
            manifest.files[JOURNAL_FILE] = sha;
          }),
        );
      }
      for await (const name of walk(dataDir)) {
        // With files in S3, only what isn't a stored file comes from the volume.
        if (conn?.files && parsePath(name)) continue;
        yield* add(name, join(dataDir, name));
      }
      if (conn?.files)
        for await (const { b, data } of fetched(conn.files)) {
          const name = blobPath(b.folder, b.hash);
          manifest.files[name] = b.hash;
          yield* entry(PREFIX + name, data.length, [data], b.modified);
        }
      const json = Buffer.from(JSON.stringify(manifest, null, 1));
      yield* entry(MANIFEST, json.length, [json]);
      yield end();
    }
    await pipeline(Readable.from(archive()), createGzip({ level: 6 }), out);
    return manifest;
  } finally {
    await conn?.close();
    await rm(copy, { force: true });
    release();
  }
}

function safePath(name: string): string {
  const path = name.startsWith(PREFIX) ? name.slice(PREFIX.length) : '';
  const parts = path.split('/');
  if (
    !path ||
    path.includes('\0') ||
    path.includes('\\') ||
    parts.some((p) => !p || p === '.' || p === '..') ||
    parts[0] === WORK_DIR ||
    parts[0] === MARKER ||
    isSidecar(path)
  )
    throw new Error(`The archive holds an unexpected path: ${name}`);
  return path;
}

async function unpack(input: AsyncIterable<Buffer>, into: string): Promise<Manifest> {
  const seen = new Map<string, string>();
  let manifest: Manifest | null = null;
  const unzip = createGunzip();
  const feeding = pipeline(Readable.from(input), unzip);
  feeding.catch(() => {});
  try {
    await readTar(unzip, async (name, size, body) => {
      if (manifest) throw new Error('The archive continues after its manifest');
      if (name === MANIFEST) {
        if (size > MANIFEST_BYTES) throw new Error('The manifest is too large');
        const parts: Buffer[] = [];
        for await (const c of body) parts.push(c);
        manifest = JSON.parse(Buffer.concat(parts).toString());
        return;
      }
      const path = safePath(name);
      if (seen.has(path)) throw new Error(`The archive holds ${path} twice`);
      const file = join(into, path);
      await mkdir(dirname(file), { recursive: true });
      await pipeline(
        Readable.from(hashed(body, (sha) => seen.set(path, sha))),
        createWriteStream(file, { flags: 'wx', mode: 0o600 }),
      );
    });
    await feeding;
  } finally {
    unzip.destroy();
  }
  const m = manifest as Manifest | null;
  if (!m) throw new Error('The archive has no manifest');
  if (m.format !== FORMAT) throw new Error(`Unknown backup format ${m.format}`);
  const listed = Object.entries(m.files ?? {});
  if (listed.length !== seen.size || listed.some(([p, sha]) => seen.get(p) !== sha))
    throw new Error('The archive does not match its manifest');
  if (!seen.has(DB_FILE)) throw new Error('The archive has no database');
  inspect(join(into, DB_FILE));
  return m;
}

const entries = async (dir: string) => (await readdir(dir)).filter((n) => n !== WORK_DIR);

type Conn = ReturnType<typeof connect>;

/** Applies pending schema steps. The first build on DSQL can take many minutes. */
async function upgrade(db: PostgresAdapter, r: Remote) {
  const pending = (await db.pending(r.scopes)).filter((p) => p.wanted > 0);
  const todo = new Set(pending.map((p) => p.scope));
  await migrateAll(db, r.scopes, {
    starting: (scope) => {
      if (todo.has(scope)) r.say?.(`Migrating ${scope}...`);
    },
    waiting: (n) => r.say?.(`Waiting for ${n} index builds...`),
  });
  return pending;
}

/** Checks, before anything changes, that remote storage can take the staged backup. */
async function prepare(next: string, m: Manifest, r: Remote, conn: Conn) {
  let rebuild = false;
  if (conn.db) {
    stageSqlite(join(next, DB_FILE), r.scopes);
    rebuild = await needsRebuild(conn.db, r.scopes, r.rebuild);
  }
  if (conn.files) {
    for (const [path, sha] of Object.entries(m.files)) {
      const at = parsePath(path);
      if (!at) continue;
      if (at.hash !== sha) throw new Error(`${path} is damaged`);
      if ((await lstat(join(next, path))).size > BUDGET.s3.objectBytes)
        throw new Error(`${path} is too large for S3`);
    }
    await conn.files.check();
  }
  // Before the restore is marked as begun, so that a build cut short blocks nothing.
  // A rebuild destroys data, so it waits for that mark.
  if (conn.db && !rebuild) await upgrade(conn.db, r);
  return rebuild;
}

/** Moves the staged backup into remote storage and leaves in `next` what stays local. */
async function fill(next: string, r: Remote, conn: Conn, rebuild: boolean) {
  if (conn.mirror) await syncJournal(next, conn.mirror);
  if (conn.db && rebuild) {
    r.say?.('The remote schema is newer than this build. Dropping its tables to rebuild them...');
    await dropTables(conn.db);
    await upgrade(conn.db, r);
  } else if (conn.db) await markInterrupted(conn.db, true);
  if (conn.files) {
    await copyBlobs(diskStorage(next), conn.files, { apply: true, replace: true });
    for (const n of await entries(next)) {
      if (!(await lstat(join(next, n))).isDirectory()) continue;
      let kept = false;
      for await (const path of walk(join(next, n), '')) {
        if (parsePath(`${n}/${path}`)) await rm(join(next, n, path));
        else kept = true;
      }
      if (!kept) await rm(join(next, n), { recursive: true });
    }
  }
  if (conn.db) {
    await copyInto(join(next, DB_FILE), conn.db, r.scopes, { hold: true });
    for (const s of ['', '-wal', '-shm', '-journal'])
      await rm(join(next, DB_FILE + s), { force: true });
  }
  writeMarker(next, r.placement);
  await rm(join(next, WORK_DIR), { recursive: true, force: true });
}

/**
 * Verifies a backup and, with `apply`, replaces the contents of `dataDir`, or of
 * the remote storage given, with it. The server must be stopped to apply. The
 * journal of deletions made since the backup is kept, and the server repeats those
 * deletions when it starts. Verifying alone never reaches remote storage.
 */
export async function restoreBackup(
  dataDir: string,
  input: AsyncIterable<Buffer>,
  apply: boolean,
  remote?: Remote | null | (() => Remote | null),
): Promise<Manifest> {
  await mkdir(dataDir, { recursive: true });
  const release = lock(dataDir, 'backup', BUSY);
  const work = join(dataDir, WORK_DIR);
  const next = join(work, 'next');
  const old = join(work, 'old');
  const marker = join(work, SWAPPING);
  let free: (() => void) | null = null;
  let conn: Conn | null = null;
  try {
    if (apply) free = lock(dataDir, 'server', 'Stop the server before restoring');
    await rm(next, { recursive: true, force: true });
    await mkdir(next);
    const manifest = await unpack(input, next);
    if (!apply) return manifest;
    const r = remoteOf(typeof remote === 'function' ? remote() : remote);
    let rebuild = false;
    if (r) {
      conn = connect(dataDir, r.placement);
      rebuild = await prepare(next, manifest, r, conn);
    }
    // After an interrupted swap, `old` may hold the only copy.
    carryJournal(next, [dataDir, old]);
    // Filling remote storage takes a while and may fail, so keep the journal on the volume.
    if (r) carryJournal(dataDir, [next]);

    await rm(old, { recursive: true, force: true });
    await mkdir(old);
    await writeFile(marker, manifest.created, { flush: true });
    if (r && conn) await fill(next, r, conn, rebuild);
    for (const n of await entries(dataDir)) await rename(join(dataDir, n), join(old, n));
    for (const n of await entries(next)) await rename(join(next, n), join(dataDir, n));
    if (conn?.db) await markInterrupted(conn.db, false);
    await rm(marker);
    await rm(old, { recursive: true, force: true });
    return manifest;
  } finally {
    await conn?.close();
    await rm(next, { recursive: true, force: true });
    free?.();
    release();
  }
}

export interface Migration {
  /** Scopes with steps to apply, or applied. */
  pending: { scope: string; applied: number; wanted: number }[];
  /** True when this run set up, or would set up, remote storage on an empty volume. */
  fresh: boolean;
}

/**
 * Lists the schema steps the remote database lacks and, with `apply`, applies them.
 * On an empty volume it sets up a new installation. Safe to repeat.
 */
export async function migrateRemote(
  dataDir: string,
  remote: Remote | null,
  apply: boolean,
): Promise<Migration> {
  const r = remoteOf(remote);
  if (!r) {
    checkSwapped(dataDir);
    await checkPlacement(dataDir, LOCAL);
    return { pending: [], fresh: false };
  }
  const release = apply ? lock(dataDir, 'backup', BUSY) : null;
  let free: (() => void) | null = null;
  let conn: Conn | null = null;
  try {
    if (apply) free = lock(dataDir, 'server', 'Stop the server before migrating');
    checkSwapped(dataDir);
    await checkPlacement(dataDir, r.placement);
    const fresh = !readMarker(dataDir);
    conn = connect(dataDir, r.placement);
    await conn.files?.check();
    let pending: Migration['pending'] = [];
    if (conn.db) {
      await checkRemote(conn.db, r.scopes);
      if (await interrupted(conn.db))
        throw new Error('A restore was interrupted. Run the restore again.');
      pending = apply
        ? await upgrade(conn.db, r)
        : (await conn.db.pending(r.scopes)).filter((p) => p.wanted > 0);
    }
    if (apply) {
      if (conn.mirror) await syncJournal(dataDir, conn.mirror);
      if (fresh) writeMarker(dataDir, r.placement);
    }
    return { pending, fresh };
  } finally {
    await conn?.close();
    free?.();
    release?.();
  }
}
