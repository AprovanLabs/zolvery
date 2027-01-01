// Reads the parts of a backup archive an export needs, without restoring it.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { readTar } from '../../deploy/tar';

const DB = 'zolvery.db';
const BLOB = /^published\/[0-9a-f]{2}\/([0-9a-f]{64})$/;
const MANIFEST_BYTES = 64 * 1024 * 1024;

export interface Archive {
  /** When the backup was taken, in milliseconds. */
  taken: number;
  db: string;
  /** The extracted copy of a published file, or null. */
  blob: (hash: string) => string | null;
}

async function* hashed(body: AsyncIterable<Buffer>, done: (sha: string) => void) {
  const h = createHash('sha256');
  for await (const c of body) {
    h.update(c);
    yield c;
  }
  done(h.digest('hex'));
}

/** Verifies an archive and extracts its database, and published files if asked, into `into`. */
export async function openArchive(file: string, into: string, blobs: boolean): Promise<Archive> {
  const seen = new Map<string, string>();
  const kept = new Map<string, string>();
  let manifest: { format: number; created: string; files: Record<string, string> } | null = null;
  const unzip = createGunzip();
  const feeding = pipeline(createReadStream(file), unzip);
  feeding.catch(() => {});
  try {
    await readTar(unzip, async (name, size, body) => {
      if (manifest) throw new Error('The archive continues after its manifest');
      if (name === 'manifest.json') {
        if (size > MANIFEST_BYTES) throw new Error('The manifest is too large');
        const parts: Buffer[] = [];
        for await (const c of body) parts.push(c);
        manifest = JSON.parse(Buffer.concat(parts).toString());
        return;
      }
      if (!name.startsWith('data/'))
        throw new Error(`The archive holds an unexpected path: ${name}`);
      const path = name.slice(5);
      if (seen.has(path)) throw new Error(`The archive holds ${path} twice`);
      const stream = hashed(body, (sha) => seen.set(path, sha));
      // Extracted names are fixed or hex, so no entry can land outside `into`.
      const key = path === DB ? DB : blobs ? BLOB.exec(path)?.[1] : undefined;
      if (key) {
        const to = join(into, key);
        await pipeline(Readable.from(stream), createWriteStream(to, { flags: 'wx', mode: 0o600 }));
        kept.set(key, to);
      } else for await (const _ of stream);
    });
    await feeding;
  } finally {
    unzip.destroy();
  }
  const m = manifest as { format: number; created: string; files: Record<string, string> } | null;
  if (!m) throw new Error('The archive has no manifest');
  if (m.format !== 1) throw new Error(`Unknown backup format ${m.format}`);
  const listed = Object.entries(m.files ?? {});
  if (listed.length !== seen.size || listed.some(([p, sha]) => seen.get(p) !== sha))
    throw new Error('The archive does not match its manifest');
  const db = kept.get(DB);
  if (!db) throw new Error('The archive has no database');
  const taken = Date.parse(m.created);
  if (!Number.isFinite(taken)) throw new Error('The manifest has no date');
  return { taken, db, blob: (hash) => (hash === DB ? null : (kept.get(hash) ?? null)) };
}
