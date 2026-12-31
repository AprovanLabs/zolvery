import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineFeature } from '../app';
import { BUDGET } from '../config';
import { Reply, StorageError } from '../http';
import { lockData } from '../store';
import { testServer } from '../testing';
import { canonicalQuery, sha256, sign } from './aws';
import { copyBlobs } from './copy';
import {
  blobPath,
  diskStorage,
  openStorage,
  PREVIEW_DIR,
  type Storage,
  s3ConfigOf,
  storageOver,
} from './index';
import { type S3Config, s3Backend, s3Client } from './s3';
import { all, fakeS3 } from './testing';

const quick = { ...BUDGET.s3, page: 3, pauseMs: 1 };

let dir: string;
const opened: Storage[] = [];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'storage-'));
});
afterEach(async () => {
  for (const s of opened.splice(0)) s.close();
  await rm(dir, { recursive: true, force: true });
});
const track = (s: Storage) => {
  opened.push(s);
  return s;
};
const inS3 = (c: S3Config, limits = quick) =>
  track(
    storageOver(
      s3Backend({ ...c, prefix: `${c.prefix}t${randomBytes(6).toString('hex')}/` }, limits),
      dir,
      10,
    ),
  );

/** Serves a blob through the app, as features do. */
const serving = defineFeature({
  name: 'serving',
  setup(app) {
    const blobs = app.blobs('files');
    app.route('POST /api/files', async (ctx) => ({
      hash: await blobs.put((await ctx.body()).text),
    }));
    app.route('GET /api/files/:hash', async ({ params }) => {
      const file = await blobs.file(params.hash);
      return file ? new Reply(file, {}) : new Reply('', {}, 404);
    });
  },
});

/** What every adapter must do. */
function suite(name: string, open: () => Storage) {
  describe(name, () => {
    let s: Storage;
    beforeEach(() => {
      s = open();
    });
    afterEach(async () => {
      for (const folder of new Set((await all(s.list())).map((b) => b.folder)))
        await s.folder(folder).sweep(() => new Set());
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
      await b.delete(gone);
      await b.delete(again);
      await b.put('again');
      expect(await s.open('one', gone)).not.toBeNull();
      release();
      await vi.waitFor(async () => expect(await s.open('one', gone)).toBeNull());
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
      expect(await copyBlobs(disk, s, { apply: true, replace: true })).toEqual(dry);
      release();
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

suite('local files', () => track(diskStorage(dir, 10)));

describe('s3', () => {
  let fake: Awaited<ReturnType<typeof fakeS3>>;
  beforeAll(async () => {
    fake = await fakeS3();
  });
  afterAll(() => fake.close());
  beforeEach(() => {
    fake.fail = null;
    fake.failures = Infinity;
    fake.calls.length = 0;
    fake.objects.clear();
  });

  suite('in a bucket', () => inS3(fake.config));

  it('tells failures from missing blobs', async () => {
    const s = inS3(fake.config);
    const b = s.folder('one');
    const h = await b.put('there');
    for (const status of [0, 403, 500, 503]) {
      fake.fail = status;
      await expect(b.get(h)).rejects.toBeInstanceOf(StorageError);
      await expect(b.file(h)).rejects.toBeInstanceOf(StorageError);
      await expect(b.put('new')).rejects.toBeInstanceOf(StorageError);
      await expect(b.delete(h)).rejects.toBeInstanceOf(StorageError);
      await expect(b.sweep(() => new Set())).rejects.toBeInstanceOf(StorageError);
      await expect(s.check()).rejects.toBeInstanceOf(StorageError);
    }
    fake.fail = 503;
    fake.failures = 2;
    expect((await b.get(h))?.toString()).toBe('there');
    await expect(
      inS3({ ...fake.config, bucket: 'no-bucket' })
        .folder('one')
        .get(h),
    ).rejects.toThrow(/NoSuchBucket/);
  });

  it('shares one fetch and refuses damaged or oversized objects', async () => {
    const b = inS3(fake.config, { ...quick, objectBytes: 100 }).folder('one');
    const h = await b.put('cached');
    fake.calls.length = 0;
    await Promise.all([b.get(h), b.file(h), b.get(h)]);
    await b.file(h);
    expect(fake.calls).toHaveLength(1);
    await expect(b.put('x'.repeat(101))).rejects.toThrow(/too large/);

    const bad = await b.put('sound');
    const big = await b.put('small');
    for (const [k, o] of fake.objects) {
      if (k.endsWith(bad)) o.data = Buffer.from('other');
      if (k.endsWith(big)) o.data = Buffer.alloc(200);
    }
    await expect(b.get(bad)).rejects.toThrow(/damaged/);
    await expect(b.get(big)).rejects.toBeInstanceOf(StorageError);
  });

  it('leaves other keys alone', async () => {
    const c = s3Client(fake.config, quick);
    await c.put('journal/deletions.jsonl', Buffer.from('{}\n'));
    const s = track(storageOver(s3Backend(fake.config, quick), dir));
    await s.folder('one').put('a');
    expect(await all(s.list())).toHaveLength(1);
    await copyBlobs(diskStorage(dir), s, { apply: true, replace: true });
    expect((await c.get('journal/deletions.jsonl'))?.toString()).toBe('{}\n');
    c.close();
  });

  it('serves through the app and answers 503 in an outage', async () => {
    const app = await testServer([serving], { env: fake.env });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { hash } = (await app.call('/api/files', { text: 'served' })).body;
      expect([...fake.objects.keys()]).toEqual([`some/prefix/${blobPath('files', hash)}`]);
      fake.fail = 403;
      expect((await app.call(`/api/files/${hash}`)).status).toBe(503);
      fake.fail = null;
      expect(await (await fetch(`${app.url}/api/files/${hash}`)).text()).toBe('served');
      expect((await fetch(`${app.url}/api/files/${sha256('no')}`)).status).toBe(404);
    } finally {
      quiet.mockRestore();
      await app.close();
    }
  });

  it('reads its settings', () => {
    expect(s3ConfigOf({})).toBeNull();
    expect(s3ConfigOf({ AWS_ACCESS_KEY_ID: 'for-the-database' })).toBeNull();
    expect(s3ConfigOf(fake.env)).toEqual(fake.config);
    const bad = (o: Record<string, string>) => () => openStorage({ ...fake.env, ...o }, dir);
    expect(bad({ ZOLVERY_STORAGE: '' })).toThrow(/ZOLVERY_STORAGE=s3/);
    expect(bad({ ZOLVERY_STORAGE: 'gcs' })).toThrow(/local or s3/);
    expect(bad({ ZOLVERY_S3_BUCKET: 'a.b.c' })).toThrow(/BUCKET/);
    expect(bad({ ZOLVERY_S3_REGION: '' })).toThrow(/REGION/);
    expect(bad({ ZOLVERY_S3_PREFIX: '../x' })).toThrow(/PREFIX/);
    expect(bad({ ZOLVERY_S3_ENDPOINT: 'ftp://x' })).toThrow(/ENDPOINT/);
    expect(bad({ AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '' })).toThrow(/AWS_ACCESS/);
  });
});

// Against a real S3-compatible service: ZOLVERY_TEST_S3=1 with the ZOLVERY_S3_* and AWS_* settings.
if (process.env.ZOLVERY_TEST_S3 === '1') {
  const real = s3ConfigOf({ ...process.env, ZOLVERY_STORAGE: 's3' })!;
  suite('s3 service', () => inS3(real));
}

it('signs as AWS documents', () => {
  const payload = sha256('');
  const headers = sign(
    {
      method: 'GET',
      path: '/test.txt',
      query: '',
      headers: {
        host: 'examplebucket.s3.amazonaws.com',
        range: 'bytes=0-9',
        'x-amz-content-sha256': payload,
      },
      payload,
    },
    { keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' },
    'us-east-1',
    's3',
    new Date('2013-05-24T00:00:00Z'),
  );
  expect(headers.authorization).toContain(
    'Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
  );
  expect(canonicalQuery({ prefix: 'a/b', 'max-keys': '2' })).toBe('max-keys=2&prefix=a%2Fb');
});

it('tidies local leftovers and reports local failures', async () => {
  const s = diskStorage(dir);
  const h = sha256('x');
  await mkdir(join(dir, PREVIEW_DIR, h.slice(0, 2)), { recursive: true });
  await writeFile(join(dir, PREVIEW_DIR, 'old.html'), 'draft');
  await writeFile(join(dir, PREVIEW_DIR, h.slice(0, 2), `${h}.1.abc`), 'half');
  await s.folder(PREVIEW_DIR).sweep(() => new Set());
  expect(await readdir(join(dir, PREVIEW_DIR), { recursive: true })).toEqual([h.slice(0, 2)]);

  await mkdir(join(dir, blobPath('one', h)), { recursive: true });
  await expect(s.folder('one').get(h)).rejects.toThrow();
});
