// Stored files, kept by their contents in folders. What every adapter shares.

import { sha256 } from '../aws';
import { evict, type FileBody } from '../http';
import { lockData } from '../store';

/** Editor previews. They are short-lived and left out of backups. */
export const PREVIEW_DIR = 'previews';

/** Says which of a batch of stored hashes are still needed. */
export type Used = (hashes: string[]) => Set<string> | Promise<Set<string>>;

/**
 * Immutable, content-addressed files for bundles and icons, in one folder.
 * Store a blob before the database refers to it, and drop the reference before
 * deleting it, so that backups stay consistent.
 * Reads resolve to null only when the blob is missing, and reject when storage fails.
 */
export interface Blobs {
  put(data: string | Uint8Array): Promise<string>;
  get(hash: string): Promise<Buffer | null>;
  /** The same blob as a response body. */
  file(hash: string): Promise<FileBody | null>;
  /**
   * An address anyone holding it can fetch the blob from for `seconds`, served as
   * `type`. It skips the server's own checks. Null where files are kept on disk.
   */
  link(hash: string, seconds: number, type: string): string | null;
  /** Removes a blob, after any running backup. The caller makes sure nothing else refers to it. */
  delete(hash: string): Promise<void>;
  /**
   * Removes every blob `used` leaves out, and leftovers of interrupted writes.
   * Nothing may be written to this folder meanwhile.
   */
  sweep(used: Used): Promise<void>;
}

/** One stored blob, as listed. */
export interface Stored {
  folder: string;
  hash: string;
  size: number;
  /** When it was written, in ms. */
  modified: number;
}

/** Every folder of stored files in one place. */
export interface Storage {
  /** The blobs of one folder. Each feature that sweeps takes a folder of its own. */
  folder(name: string): Blobs;
  /** Every blob in every folder, a page at a time, `PREVIEW_DIR` included. */
  list(): AsyncIterable<Stored>;
  /** A blob's bytes as a stream, or null when it is missing. */
  open(folder: string, hash: string): Promise<AsyncIterable<Buffer> | null>;
  /** Rejects when storage can't be reached. */
  check(): Promise<void>;
  /** Releases connections. */
  close(): void;
}

/** What an adapter provides. Paths are `<folder>/<aa>/<sha256>`, as on disk. */
export interface Backend {
  write(path: string, data: Buffer, hash: string): Promise<void>;
  read(path: string, hash: string): Promise<Buffer | null>;
  file(path: string, hash: string): Promise<FileBody | null>;
  open(path: string, hash: string): Promise<AsyncIterable<Buffer> | null>;
  /** See `Blobs.link`. Absent where files have no address of their own. */
  link?(path: string, seconds: number, type: string): string;
  /** The name `file()` caches under. */
  cacheKey(path: string): string;
  /** Removes a blob. A synchronous adapter returns nothing. */
  remove(path: string): void | Promise<void>;
  /** Blobs in one folder, or in all. `tidy` removes leftovers of interrupted writes. */
  list(folder: string | null, tidy: boolean): AsyncIterable<Stored>;
  /** Removals that may run at once. */
  parallel: number;
  check(): Promise<void>;
  close(): void;
}

const SWEEP_BATCH = 2000;
export const isBlob = (hash: string) => /^[0-9a-f]{64}$/.test(hash);
export const isFolder = (name: string) => /^[a-z][a-z0-9-]{0,39}$/.test(name);
export const blobPath = (folder: string, hash: string) => `${folder}/${hash.slice(0, 2)}/${hash}`;

/** The folder and hash a path names, or null for any other path. */
export function parsePath(path: string): { folder: string; hash: string } | null {
  const [folder, shard, hash, ...rest] = path.split('/');
  if (rest.length || !hash || !isFolder(folder) || !isBlob(hash) || hash.slice(0, 2) !== shard)
    return null;
  return { folder, hash };
}

function named(folder: string) {
  if (!isFolder(folder)) throw new Error(`Bad storage folder "${folder}"`);
  return folder;
}

const backends = new WeakMap<Storage, Backend>();
/** The adapter under `storage`, for tools that run while the server is stopped. */
export const backendOf = (storage: Storage) => backends.get(storage)!;

/** `dataDir` holds the lock that postpones removals while a backup runs. */
export function storageOver(backend: Backend, dataDir: string, retryMs = 2000): Storage {
  const folders = new Map<string, Blobs>();
  const storage: Storage = {
    folder(name) {
      let blobs = folders.get(name);
      if (!blobs) {
        blobs = folderOver(backend, named(name), dataDir, retryMs);
        folders.set(name, blobs);
      }
      return blobs;
    },
    list: () => backend.list(null, false),
    open: async (folder, hash) =>
      isBlob(hash) ? backend.open(blobPath(named(folder), hash), hash) : null,
    check: () => backend.check(),
    close: () => backend.close(),
  };
  backends.set(storage, backend);
  return storage;
}

function folderOver(backend: Backend, folder: string, dataDir: string, retryMs: number): Blobs {
  const path = (hash: string) => blobPath(folder, hash);
  // Removals waiting for a backup to finish, and those under way.
  const waiting = new Set<string>();
  const removing = new Map<string, Promise<void>>();
  let timer: NodeJS.Timeout | undefined;
  let flushing: Promise<void> | null = null;

  const later = () => {
    timer ??= setTimeout(() => {
      timer = undefined;
      Promise.resolve()
        .then(flush)
        .catch((e) => console.error(e));
    }, retryMs).unref();
  };

  /** Removes what waits, a few at a time, so a backup never waits long for the lock. */
  const flush = (): void | Promise<void> => {
    if (flushing) return flushing;
    while (waiting.size) {
      const release = lockData(dataDir, 'backup');
      if (!release) return later();
      const group: Promise<void>[] = [];
      try {
        for (const hash of waiting) {
          const done = backend.remove(path(hash));
          waiting.delete(hash);
          if (!done) continue;
          const tracked = done.finally(() => removing.delete(hash));
          removing.set(hash, tracked);
          group.push(tracked);
          if (group.length >= backend.parallel) break;
        }
      } catch (e) {
        release();
        throw e;
      }
      if (!group.length) {
        release();
        continue;
      }
      flushing = Promise.allSettled(group).then((all) => {
        release();
        flushing = null;
        const failed = all.find((r) => r.status === 'rejected');
        // The next sweep finds whatever is left.
        if (failed) {
          waiting.clear();
          throw failed.reason;
        }
        return flush();
      });
      return flushing;
    }
  };

  const drop = async (hashes: Iterable<string>) => {
    for (const hash of hashes) {
      evict(backend.cacheKey(path(hash)));
      waiting.add(hash);
    }
    if (!timer) await flush();
  };

  return {
    async put(data) {
      const bytes =
        typeof data === 'string'
          ? Buffer.from(data)
          : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
      const hash = sha256(bytes);
      waiting.delete(hash);
      await removing.get(hash)?.catch(() => {});
      await backend.write(path(hash), bytes, hash);
      waiting.delete(hash);
      return hash;
    },
    get: async (hash) => (isBlob(hash) ? backend.read(path(hash), hash) : null),
    link: (hash, seconds, type) =>
      isBlob(hash) ? (backend.link?.(path(hash), seconds, type) ?? null) : null,
    file: async (hash) => (isBlob(hash) ? backend.file(path(hash), hash) : null),
    async delete(hash) {
      if (isBlob(hash)) await drop([hash]);
    },
    async sweep(used) {
      let batch: string[] = [];
      const prune = async () => {
        if (!batch.length) return;
        const keep = await used(batch);
        await drop(batch.filter((h) => !keep.has(h)));
        batch = [];
      };
      for await (const { hash } of backend.list(folder, true)) {
        if (waiting.has(hash)) continue;
        batch.push(hash);
        if (batch.length >= SWEEP_BATCH) await prune();
      }
      await prune();
    },
  };
}
