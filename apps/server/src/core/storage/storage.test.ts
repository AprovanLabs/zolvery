import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineFeature } from '../app';
import { canonicalQuery, sha256, sign } from '../aws';
import { Reply, StorageError } from '../http';
import { testServer } from '../testing';
import { copyBlobs } from './copy';
import { blobPath, diskStorage, openStorage, PREVIEW_DIR, s3ConfigOf, storageOver } from './index';
import { s3Backend, s3Client } from './s3';
import { dir, inS3, quick, scratch, suite, track } from './suite';
import { all, fakeS3 } from './testing';

scratch();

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

  it('links to a blob for a while', async () => {
    const b = inS3(fake.config).folder('one');
    const h = await b.put('linked');
    const link = b.link(h, 60, 'text/plain')!;
    expect(new URL(link).searchParams.get('X-Amz-Expires')).toBe('60');
    const res = await fetch(link);
    expect(res.headers.get('content-type')).toBe('text/plain');
    expect(await res.text()).toBe('linked');
    expect((await fetch(link.replace('Expires=60', 'Expires=90'))).status).toBe(403);
    expect(b.link('nope', 60, 'text/plain')).toBeNull();
    expect(diskStorage(dir).folder('one').link(h, 60, 'text/plain')).toBeNull();

    const aws = s3Client({ ...fake.config, endpoint: null, prefix: '' });
    expect(aws.link('a/b', 60, 'text/plain')).toMatch(
      /^https:\/\/test-bucket\.s3\.us-east-2\.amazonaws\.com\/a\/b\?X-Amz-Algorithm=/,
    );
    aws.close();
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
