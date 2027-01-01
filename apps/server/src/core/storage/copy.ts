// Copies stored files from one storage to another, such as from an unpacked backup into S3.
import { buffer } from 'node:stream/consumers';
import { sha256 } from '../aws';
import { backendOf, blobPath, PREVIEW_DIR, type Storage, type Stored } from './blobs';

export interface Copied {
  /** Blobs copied, or that would be in a dry run, and their bytes. */
  copied: number;
  bytes: number;
  /** Blobs the destination already held. */
  present: number;
  /** Blobs removed from the destination, or that would be. */
  removed: number;
}

async function* kept(s: Storage) {
  for await (const b of s.list()) if (b.folder !== PREVIEW_DIR) yield b;
}

async function read(s: Storage, { folder, hash }: Stored) {
  const path = blobPath(folder, hash);
  const body = await s.open(folder, hash);
  if (!body) throw new Error(`${path} is missing`);
  const data = await buffer(body);
  if (sha256(data) !== hash) throw new Error(`${path} is damaged`);
  return data;
}

/**
 * Copies every blob of `from` into `to`, leaving out previews. Safe to repeat.
 * Without `apply` it only verifies `from` and counts. With `apply` it reads each
 * blob back from `to`. With `replace` it then removes blobs `from` lacks, ignoring
 * the backup lock, so use that only while the server is stopped.
 */
export async function copyBlobs(
  from: Storage,
  to: Storage,
  { apply = false, replace = false } = {},
): Promise<Copied> {
  const out: Copied = { copied: 0, bytes: 0, present: 0, removed: 0 };
  const dest = backendOf(to);
  const extra = new Set<string>();
  for await (const b of kept(to)) extra.add(blobPath(b.folder, b.hash));

  const one = async (b: Stored) => {
    const path = blobPath(b.folder, b.hash);
    const data = await read(from, b);
    const there = extra.delete(path);
    if (there) out.present++;
    else {
      out.copied++;
      out.bytes += data.length;
    }
    if (!apply) return;
    if (there && (await read(to, b).catch(() => null))) return;
    await dest.write(path, data, b.hash);
    await read(to, b);
  };

  let group: Promise<void>[] = [];
  const settle = async () => {
    const failed = (await Promise.allSettled(group)).find((r) => r.status === 'rejected');
    group = [];
    if (failed) throw failed.reason;
  };
  for await (const b of kept(from)) {
    group.push(one(b));
    group.at(-1)!.catch(() => {});
    if (group.length >= 4) await settle();
  }
  await settle();

  if (replace) {
    out.removed = extra.size;
    if (apply)
      for (const path of extra) {
        group.push(Promise.resolve(dest.remove(path)));
        group.at(-1)!.catch(() => {});
        if (group.length >= 4) await settle();
      }
    await settle();
  }
  return out;
}
