// Backs up and restores everything in DATA_DIR as one .tar.gz stream.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import {
  carryJournal,
  JOURNAL_FILE,
  JOURNAL_PART,
  journalCopy,
} from '../apps/server/src/core/journal';
import { isPartialBlob, PREVIEW_DIR } from '../apps/server/src/core/storage';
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
      ([WORK_DIR, DB_FILE, PREVIEW_DIR, JOURNAL_FILE, JOURNAL_PART].includes(d.name) ||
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

/**
 * Writes a consistent copy of `dataDir` while the server keeps running. Stored
 * files stay in place from before the database snapshot until the copy is done.
 */
export async function createBackup(dataDir: string, out: Writable): Promise<Manifest> {
  const live = join(dataDir, DB_FILE);
  if (!existsSync(live)) throw new Error(`There is no database in ${dataDir}`);
  const release = lock(dataDir, 'backup', BUSY);
  const work = join(dataDir, WORK_DIR);
  const copy = join(work, 'snapshot.db');
  try {
    if (existsSync(join(work, SWAPPING)))
      throw new Error('A restore was interrupted. Run the restore again.');
    await rm(copy, { force: true });
    const db = new DatabaseSync(live, { timeout: 10_000 });
    try {
      db.exec('PRAGMA cache_size = -4096; PRAGMA temp_store = FILE;');
      db.prepare('VACUUM INTO ?').run(copy);
    } finally {
      db.close();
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
      const journal = journalCopy(dataDir);
      if (journal) {
        yield* entry(
          PREFIX + JOURNAL_FILE,
          journal.length,
          hashed(Readable.from([journal]), (sha) => {
            manifest.files[JOURNAL_FILE] = sha;
          }),
        );
      }
      for await (const name of walk(dataDir)) yield* add(name, join(dataDir, name));
      const json = Buffer.from(JSON.stringify(manifest, null, 1));
      yield* entry(MANIFEST, json.length, [json]);
      yield end();
    }
    await pipeline(Readable.from(archive()), createGzip({ level: 6 }), out);
    return manifest;
  } finally {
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

/**
 * Verifies a backup and, with `apply`, replaces the contents of `dataDir` with it.
 * The server must be stopped to apply. The journal of deletions made since the
 * backup is kept, and the server repeats those deletions when it starts.
 */
export async function restoreBackup(
  dataDir: string,
  input: AsyncIterable<Buffer>,
  apply: boolean,
): Promise<Manifest> {
  await mkdir(dataDir, { recursive: true });
  const release = lock(dataDir, 'backup', BUSY);
  const work = join(dataDir, WORK_DIR);
  const next = join(work, 'next');
  const old = join(work, 'old');
  const marker = join(work, SWAPPING);
  let free: (() => void) | null = null;
  try {
    if (apply) free = lock(dataDir, 'server', 'Stop the server before restoring');
    await rm(next, { recursive: true, force: true });
    await mkdir(next);
    const manifest = await unpack(input, next);
    if (!apply) return manifest;
    // After an interrupted swap, `old` may hold the only copy.
    carryJournal(next, [dataDir, old]);

    await rm(old, { recursive: true, force: true });
    await mkdir(old);
    await writeFile(marker, manifest.created, { flush: true });
    for (const n of await entries(dataDir)) await rename(join(dataDir, n), join(old, n));
    for (const n of await entries(next)) await rename(join(next, n), join(dataDir, n));
    await rm(marker);
    await rm(old, { recursive: true, force: true });
    return manifest;
  } finally {
    await rm(next, { recursive: true, force: true });
    free?.();
    release();
  }
}
