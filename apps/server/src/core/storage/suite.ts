// What every storage adapter must do.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../aws';
import { BUDGET } from '../config';
import { lockData } from '../store';
import { copyBlobs } from './copy';
import { backendOf, blobPath, diskStorage, PREVIEW_DIR, type Storage, storageOver } from './index';
import { type S3Config, s3Backend } from './s3';
import { all } from './testing';

export const quick = { ...BUDGET.s3, page: 3, pauseMs: 1 };

export let dir: string;
const opened: Storage[] = [];
/** Gives each test a scratch folder and closes the storage it opened. */
export function scratch() {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'storage-'));
  });
  afterEach(async () => {
    for (const s of opened.splice(0)) s.close();
    await rm(dir, { recursive: true, force: true });
  });
}
export const track = (s: Storage) => {
  opened.push(s);
  return s;
};
export const inS3 = (c: S3Config, limits = quick) =>
  track(
    storageOver(
      s3Backend({ ...c, prefix: `${c.prefix}t${randomBytes(6).toString('hex')}/` }, limits),
      dir,
      10,
    ),
  );

/** What every adapter must do. */
export function suite(name: string, open: () => Storage) {
  describe(name, () => {
    let s: Storage;
    beforeEach(() => {
      s = open();
    });
    afterEach(async () => {
      const backend = backendOf(s);
      for (const b of await all(s.list())) await backend.remove(blobPath(b.folder, b.hash));
    });

    it('stores blobs by the hash of their contents', async () => {
      await s.check();
      const b = s.folder('one');
      const h = await b.put('hello');
      expect(h).toBe(sha256('hello'));
      expect(await b.put(Buffer.from('hello'))).toBe(h);
      expect((await b.get(h))?.toString()).toBe('hello');
      expect((await b.file(h))?.size).toBe(5);
      expect((await buffer((await s.open('one', h))!)).toString()).toBe('hello');

      const empty = await b.put('');
      expect((await b.get(empty))?.length).toBe(0);
      const bytes = randomBytes(300_000);
      const view = new Uint8Array(bytes.buffer, bytes.byteOffset + 10, 299_000);
      expect((await b.get(await b.put(view)))?.equals(bytes.subarray(10, 299_010))).toBe(true);
    });

    it('answers null for missing and malformed blobs', async () => {
      const b = s.folder('one');
      for (const h of [sha256('absent'), '../etc/passwd', '']) {
        expect(await b.get(h)).toBeNull();
        expect(await b.file(h)).toBeNull();
        expect(await s.open('one', h)).toBeNull();
        await b.delete(h);
      }
      expect(() => s.folder('../x')).toThrow();
    });

    it('keeps folders apart and deletes', async () => {
      const [one, two] = [s.folder('one'), s.folder('two')];
      const h = await one.put('shared');
      await two.put('shared');
      await one.file(h);
      await one.delete(h);
      expect(await one.get(h)).toBeNull();
      expect(await one.file(h)).toBeNull();
      expect(await two.get(h)).not.toBeNull();
      await one.put('shared');
      expect(await one.get(h)).not.toBeNull();
    });

    it('lists every blob', async () => {
      const want: string[] = [];
      for (let i = 0; i < 8; i++) {
        const folder = i % 2 ? 'one' : 'two';
        want.push(blobPath(folder, await s.folder(folder).put(`blob ${i}`)));
      }
      const got = await all(s.list());
      expect(got.map((b) => blobPath(b.folder, b.hash)).sort()).toEqual(want.sort());
      expect(got[0].size).toBe(6);
      expect(Math.abs(got[0].modified - Date.now())).toBeLessThan(600_000);
    });

    it('sweeps what is unused', async () => {
      const b = s.folder('one');
      const other = await s.folder('two').put('other');
      const hashes = await Promise.all(Array.from({ length: 10 }, (_, i) => b.put(`n${i}`)));
      await b.sweep(async () => new Set(hashes.slice(0, 2)));
      const left = (await all(s.list())).map((x) => x.hash).sort();
      expect(left).toEqual([other, ...hashes.slice(0, 2)].sort());
    });

    it('postpones removal while a backup runs', async () => {
      const b = s.folder('one');
      const gone = await b.put('gone');
      const again = await b.put('again');
      const release = lockData(dir, 'backup')!;
      try {
        await b.delete(gone);
        await b.delete(again);
        await b.put('again');
        expect(await s.open('one', gone)).not.toBeNull();
      } finally {
        release();
      }
      await vi.waitFor(async () => expect(await s.open('one', gone)).toBeNull(), 10_000);
      expect(await s.open('one', again)).not.toBeNull();
    });

    it('copies blobs in and out', async () => {
      const disk = diskStorage(join(dir, 'staged'));
      const back = diskStorage(join(dir, 'back'));
      for (let i = 0; i < 6; i++) await disk.folder(i % 2 ? 'one' : 'two').put(`copy ${i}`);
      await disk.folder(PREVIEW_DIR).put('draft');
      const stale = await s.folder('one').put('stale');

      const dry = { copied: 6, bytes: 36, present: 0, removed: 1 };
      expect(await copyBlobs(disk, s, { replace: true })).toEqual(dry);
      expect(await all(s.list())).toHaveLength(1);

      // A restore holds the backup lock.
      const release = lockData(dir, 'backup')!;
      try {
        expect(await copyBlobs(disk, s, { apply: true, replace: true })).toEqual(dry);
      } finally {
        release();
      }
      expect(await s.open('one', stale)).toBeNull();
      expect(await copyBlobs(disk, s, { apply: true })).toEqual({
        copied: 0,
        bytes: 0,
        present: 6,
        removed: 0,
      });
      expect((await copyBlobs(s, back, { apply: true })).copied).toBe(6);
    });
  });
}
