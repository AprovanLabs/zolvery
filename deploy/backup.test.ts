import { existsSync } from 'node:fs';
import {
  appendFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auth, cookieFrom, signIn, visit } from '../apps/server/src/auth/testing';
import { defineFeature, PLAYERS } from '../apps/server/src/core/app';
import { BUDGET } from '../apps/server/src/core/config';
import { JOURNAL_FILE, openJournal } from '../apps/server/src/core/journal';
import { diskStorage, PREVIEW_DIR } from '../apps/server/src/core/storage';
import {
  claimData,
  DB_FILE,
  lockData,
  openStore,
  SWAPPING,
  WORK_DIR,
} from '../apps/server/src/core/store';
import { testServer } from '../apps/server/src/core/testing';
import { createBackup, restoreBackup } from './backup';
import { end, entry } from './tar';

let root: string;
let dir: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'backup-'));
  dir = join(root, 'data');
});
afterEach(() => {
  vi.restoreAllMocks();
  return rm(root, { recursive: true, force: true });
});

async function save(from = dir) {
  const out = new PassThrough();
  const bytes = buffer(out);
  await createBackup(from, out);
  return bytes;
}
const load = (bytes: Buffer, apply = true, to = dir) =>
  restoreBackup(to, Readable.from([bytes]), apply);

async function seed() {
  const store = openStore(join(dir, DB_FILE));
  await store.migrate('t', ['CREATE TABLE t (v TEXT)']);
  await store.run("INSERT INTO t VALUES ('before')");
  return store;
}
async function rows(from = dir) {
  const store = openStore(join(from, DB_FILE));
  const all = (await store.all<{ v: string }>('SELECT v FROM t')).map((r) => r.v);
  await store.close();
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
    const store = await seed();
    const blobs = diskStorage(dir).folder('published');
    const hash = await blobs.put('rules');
    const long = join(dir, 'x'.repeat(60), 'y'.repeat(60));
    await mkdir(join(long, '..'));
    await writeFile(long, '');
    const bytes = await save();

    await store.run("UPDATE t SET v = 'after'");
    await store.close();
    await blobs.delete(hash);
    await writeFile(join(dir, 'extra'), 'x');

    const m = await load(bytes, false);
    expect(m.migrations).toEqual({ t: 1 });
    expect(await rows()).toEqual(['after']);

    await load(bytes);
    expect(await rows()).toEqual(['before']);
    expect((await blobs.get(hash))?.toString()).toBe('rules');
    expect(await readFile(long, 'utf8')).toBe('');
    expect(existsSync(join(dir, 'extra'))).toBe(false);

    await load(bytes, true, join(root, 'fresh'));
    expect(await rows(join(root, 'fresh'))).toEqual(['before']);
  });

  it('keeps files removed during a backup until it ends', async () => {
    const blobs = diskStorage(dir, 10).folder('published');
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
    await (await seed()).close();
    const bytes = await save();
    const release = claimData(dir);
    expect(() => claimData(dir)).toThrow(/in use/);
    await expect(load(bytes)).rejects.toThrow(/Stop the server/);
    release();
    await load(bytes);
  });

  it('leaves data alone when the archive is bad', async () => {
    await (await seed()).close();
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
    expect(await rows()).toEqual(['before']);
    expect(await readdir(root)).toEqual(['data']);
    await expect(save(join(root, 'none'))).rejects.toThrow(/no database/);
  });
});

describe('deletions', () => {
  const scores = defineFeature({
    name: 'scores',
    after: ['auth'],
    migrations: ['CREATE TABLE scores (player TEXT)'],
    setup(app) {
      app.services.get(PLAYERS).onDelete(async (id) => {
        await app.store.run('DELETE FROM scores WHERE player = ?', id);
      });
    },
  });

  it('stay deleted after a restore', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    let s = await testServer([auth, scores], { dataDir: dir });
    const ada = await signIn(s, 'ada');
    const bob = await signIn(s, 'bob');
    for (const p of [ada, bob])
      await s.app.store.run('INSERT INTO scores (player) VALUES (?)', p.id);
    const bytes = await save();

    const res = await fetch(`${s.url}/api/account/delete`, {
      method: 'POST',
      headers: { ...ada.headers, 'content-type': 'application/json' },
      body: '{}',
    });
    const { to } = await res.json();
    await visit(s, to, `${ada.cookie}; ${cookieFrom(res, 'flow')}`);
    await s.close();

    await load(bytes, false);
    await load(bytes);
    // A second restore before the server starts keeps the record too.
    await load(bytes);
    s = await testServer([auth, scores], { dataDir: dir });
    try {
      expect(await s.app.store.all('SELECT id FROM players')).toEqual([{ id: bob.id }]);
      expect(await s.app.store.all('SELECT player FROM scores')).toEqual([{ player: bob.id }]);
      expect((await s.call('/api/account', undefined, ada.headers)).status).toBe(401);
      expect((await s.call('/api/account', undefined, bob.headers)).status).toBe(200);
    } finally {
      await s.close();
    }
  });

  it('survive an interrupted swap and travel in later backups', async () => {
    await (await seed()).close();
    await mkdir(join(dir, PREVIEW_DIR));
    await writeFile(join(dir, PREVIEW_DIR, 'a.html'), 'draft');
    const early = await save();
    expect(Object.keys((await load(early, false)).files)).toEqual([DB_FILE]);

    openJournal(dir).set({ kind: 'k', key: 'one', value: 'secret', hold: true });
    const later = await save();
    await load(later, true, join(root, 'fresh'));
    expect(openJournal(join(root, 'fresh')).get('k', 'one')).toBe('secret');

    openJournal(dir).set({ kind: 'k', key: 'one', value: null });
    const old = join(dir, WORK_DIR, 'old');
    await mkdir(old);
    await writeFile(join(dir, WORK_DIR, SWAPPING), '');
    for (const n of [DB_FILE, JOURNAL_FILE]) await rename(join(dir, n), join(old, n));
    await load(later);
    expect(openJournal(dir).get('k', 'one')).toBeNull();
    expect(await readFile(join(dir, JOURNAL_FILE), 'utf8')).not.toContain('secret');
  });

  it('expire, except held ones, and skip torn lines', async () => {
    const j = openJournal(dir);
    j.set({ kind: 'k', key: 'a', value: '1' }, { kind: 'k', key: 'b', value: '2', hold: true });
    await appendFile(join(dir, JOURNAL_FILE), '{"at":');
    openJournal(dir).set({ kind: 'k', key: 'c', value: '3' });
    expect(openJournal(dir).keys('k')).toEqual(['a', 'b', 'c']);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + BUDGET.journalKeepMs + 1000);
    const after = openJournal(dir);
    expect(after.keys('k')).toEqual(['b']);
    after.set({ kind: 'k', key: 'b', value: null });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + BUDGET.journalKeepMs + 1000);
    after.compact();
    expect(existsSync(join(dir, JOURNAL_FILE))).toBe(false);
  });
});
