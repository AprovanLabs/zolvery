// Pictures players upload: reading them from a request and keeping their files.
import { join } from 'node:path';
import type { App } from './app';
import { HttpError } from './http';
import { gauge } from './limit';
import { openBlobs } from './store';

/** The bytes of a base64 upload of at most `max` bytes. */
export function readUpload(v: unknown, max: number, say: { bad: string; large: string }): Buffer {
  if (typeof v !== 'string') throw new HttpError(400, say.bad);
  if (v.length > Math.ceil(max / 3) * 4) throw new HttpError(413, say.large);
  const data = Buffer.from(v, 'base64');
  if (data.length > max) throw new HttpError(413, say.large);
  return data;
}

/** Runs at most `max` uploads at once, so their bodies can't fill memory together. */
export function uploadGate(max: number) {
  const reading = gauge(max);
  return async <T>(work: () => Promise<T>): Promise<T> => {
    const release = reading('');
    if (!release) throw new HttpError(503, 'Zolvery is busy right now. Try again in a moment.');
    try {
      return await work();
    } finally {
      release();
    }
  };
}

/**
 * A folder of uploaded files that one feature's rows refer to. `used` says
 * which hashes are still needed. Files nothing uses go at startup, hourly, and
 * on `sweep()`.
 */
export function keptBlobs(
  app: App,
  folder: string,
  used: (hashes: string[]) => Set<string>,
  /** Drops rows no longer wanted, before each sweep. */
  expire?: () => void,
) {
  // A folder of its own, so sweeping it can't touch other features' files.
  const blobs = openBlobs(join(app.config.dataDir, folder));
  let turn: Promise<unknown> = Promise.resolve();
  // Writing files and removing unused ones never overlap.
  const alone = <T>(work: () => Promise<T>): Promise<T> => {
    const next = turn.then(work);
    turn = next.catch(() => {});
    return next;
  };
  const sweep = () =>
    alone(async () => {
      expire?.();
      await blobs.sweep(used);
    }).catch((e) => console.error(e));
  app.onStart(sweep);
  app.every(3600_000, sweep);
  app.onClose(() => alone(async () => {}));
  const unused = async (hashes: string[]) => {
    const kept = used(hashes);
    for (const h of hashes) if (!kept.has(h)) await blobs.delete(h);
  };
  const keepAll = <T>(all: Buffer[], record: (hashes: string[]) => T): Promise<T> =>
    alone(async () => {
      const hashes: string[] = [];
      try {
        for (const data of all) hashes.push(await blobs.put(data));
        return record(hashes);
      } catch (e) {
        await unused(hashes);
        throw e;
      }
    });
  return {
    file: blobs.file,
    get: blobs.get,
    sweep,
    /**
     * Stores `data` and hands its hash to `record`, which refers to it in the
     * database. When `record` throws, the file goes again unless something uses it.
     */
    keep: <T>(data: Buffer, record: (hash: string) => T): Promise<T> =>
      keepAll([data], ([hash]) => record(hash)),
    /** Like `keep()`, for several files one row refers to. */
    keepAll,
    /** Removes files once no row refers to them. */
    drop: (...hashes: string[]) => alone(() => unused(hashes)).catch((e) => console.error(e)),
  };
}
