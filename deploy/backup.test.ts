import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimData, DB_FILE, lockData, openBlobs, openStore } from '../apps/server/src/core/store';
import { createBackup, restoreBackup } from './backup';
import { end, entry } from './tar';

let root: string;
let dir: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'backup-'));
  dir = join(root, 'data');
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function save(from = dir) {
  const out = new PassThrough();
  const bytes = buffer(out);
  await createBackup(from, out);
  return bytes;
}
const load = (bytes: Buffer, apply = true, to = dir) =>
  restoreBackup(to, Readable.from([bytes]), apply);

function seed() {
  const store = openStore(join(dir, DB_FILE));
  store.migrate('t', ['CREATE TABLE t (v TEXT)']);
  store.run("INSERT INTO t VALUES ('before')");
  return store;
}
function rows(from = dir) {
  const store = openStore(join(from, DB_FILE));
  const all = store.all<{ v: string }>('SELECT v FROM t').map((r) => r.v);
  store.close();
  return all;
}

async function tarOf(files: Record<string, string>) {
  const parts: Buffer[] = [];
  for (const [name, body] of Object.entries(files)) {
    const b = Buffer.from(body);
    for await (const c of entry(name, b.length, [b])) parts.push(c);
  }
  return gzipSync(Buffer.concat([...parts, end()]));
}

describe('backup', () => {
  it('restores the database and files taken from a running store', async () => {
    const store = seed();
    const blobs = openBlobs(join(dir, 'published'));
    const hash = await blobs.put('rules');
    const long = join(dir, 'x'.repeat(60), 'y'.repeat(60));
    await mkdir(join(long, '..'));
    await writeFile(long, '');
    const bytes = await save();

    store.run("UPDATE t SET v = 'after'");
    store.close();
    await blobs.delete(hash);
    await writeFile(join(dir, 'extra'), 'x');

    const m = await load(bytes, false);
    expect(m.migrations).toEqual({ t: 1 });
    expect(rows()).toEqual(['after']);

    await load(bytes);
    expect(rows()).toEqual(['before']);
    expect((await blobs.get(hash))?.toString()).toBe('rules');
    expect(await readFile(long, 'utf8')).toBe('');
    expect(existsSync(join(dir, 'extra'))).toBe(false);

    await load(bytes, true, join(root, 'fresh'));
    expect(rows(join(root, 'fresh'))).toEqual(['before']);
  });

  it('keeps files removed during a backup until it ends', async () => {
    const blobs = openBlobs(join(dir, 'published'), 10);
    const gone = await blobs.put('gone');
    const again = await blobs.put('again');
    const release = lockData(dir, 'backup')!;
    await blobs.delete(gone);
    await blobs.delete(again);
    await blobs.put('again');
    expect(await blobs.get(gone)).not.toBeNull();
    release();
    await vi.waitFor(async () => expect(await blobs.get(gone)).toBeNull());
    expect(await blobs.get(again)).not.toBeNull();
  });

  it('refuses to restore under a running server', async () => {
    seed().close();
    const bytes = await save();
    const release = claimData(dir);
    expect(() => claimData(dir)).toThrow(/in use/);
    await expect(load(bytes)).rejects.toThrow(/Stop the server/);
    release();
    await load(bytes);
  });

  it('leaves data alone when the archive is bad', async () => {
    seed().close();
    const bytes = await save();
    const manifest = JSON.stringify({ format: 1, created: '', migrations: {}, files: {} });
    await expect(load(bytes.subarray(0, bytes.length - 20))).rejects.toThrow();
    await expect(load(Buffer.from('nope'))).rejects.toThrow();
    await expect(load(await tarOf({ 'data/../evil': 'x' }))).rejects.toThrow(/unexpected/);
    await expect(load(await tarOf({ 'data/a': 'x' }))).rejects.toThrow(/manifest/);
    await expect(load(await tarOf({ 'data/a': 'x', 'manifest.json': manifest }))).rejects.toThrow(
      /manifest/,
    );
    await expect(load(await tarOf({ 'manifest.json': manifest }))).rejects.toThrow(/database/);
    expect(rows()).toEqual(['before']);
    expect(await readdir(root)).toEqual(['data']);
    await expect(save(join(root, 'none'))).rejects.toThrow(/no database/);
  });
});
