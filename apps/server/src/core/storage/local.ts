// Stored files in folders inside DATA_DIR.
import { createReadStream, rmSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { type Backend, isBlob, isFolder, PREVIEW_DIR, type Stored } from './blobs';

/** True for the name of a blob still being written. */
export const isPartialBlob = (name: string) => /^[0-9a-f]{64}\.\d+\.[0-9a-z]*$/.test(name);

const missing = (e: NodeJS.ErrnoException) => e.code === 'ENOENT' || e.code === 'ENOTDIR';
const orNull = (e: NodeJS.ErrnoException) => {
  if (missing(e)) return null;
  throw e;
};
const entries = (dir: string) =>
  readdir(dir, { withFileTypes: true }).catch((e) => orNull(e) ?? []);

export function localBackend(root: string): Backend {
  const at = (path: string) => join(root, path);

  async function* inFolder(folder: string, tidy: boolean): AsyncGenerator<Stored> {
    for (const shard of await entries(at(folder))) {
      const dir = at(`${folder}/${shard.name}`);
      if (tidy && folder === PREVIEW_DIR && shard.isFile() && shard.name.endsWith('.html'))
        // Previews an earlier release left behind.
        rmSync(dir, { force: true });
      if (!shard.isDirectory() || !/^[0-9a-f]{2}$/.test(shard.name)) continue;
      for (const name of await readdir(dir).catch((e) => orNull(e) ?? [])) {
        const file = join(dir, name);
        if (isPartialBlob(name)) {
          if (tidy) rmSync(file, { force: true });
          continue;
        }
        if (!isBlob(name) || !name.startsWith(shard.name)) continue;
        const s = await stat(file).catch(orNull);
        if (s) yield { folder, hash: name, size: s.size, modified: s.mtimeMs };
      }
    }
  }

  return {
    parallel: 1,
    async write(path, data) {
      const file = at(path);
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
      await writeFile(tmp, data);
      await rename(tmp, file);
    },
    read: (path) => readFile(at(path)).catch(orNull),
    async file(path) {
      const s = await stat(at(path)).catch(orNull);
      return s?.isFile() ? { path: at(path), size: s.size, immutable: true } : null;
    },
    async open(path) {
      const s = await stat(at(path)).catch(orNull);
      return s ? createReadStream(at(path)) : null;
    },
    cacheKey: at,
    remove: (path) => rmSync(at(path), { force: true }),
    async *list(folder, tidy) {
      if (folder) return yield* inFolder(folder, tidy);
      const all = (await entries(root)).filter((d) => d.isDirectory() && isFolder(d.name));
      for (const name of all.map((d) => d.name).sort()) yield* inFolder(name, tidy);
    },
    check: async () => {},
    close() {},
  };
}
