// Runs the storage suite against a real bucket: `pnpm test:s3` with the ZOLVERY_S3_* and
// AWS_* settings. Everything goes under a prefix of this run's own and is removed after.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineFeature } from '../app';
import { sha256 } from '../aws';
import { BUDGET } from '../config';
import { Reply } from '../http';
import { testServer } from '../testing';
import { s3ConfigOf } from './index';
import { s3Client } from './s3';
import { dir, inS3, scratch, suite } from './suite';
import { all } from './testing';

if (process.env.ZOLVERY_TEST_S3 !== '1') it.skip('needs pnpm test:s3', () => {});
else
  describe('s3 service', () => {
    const base = s3ConfigOf({ ...process.env, ZOLVERY_STORAGE: 's3' })!;
    const run = {
      ...base,
      prefix: `${base.prefix}zolvery-test-${randomBytes(6).toString('hex')}/`,
    };
    const client = s3Client(run);
    vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
    scratch();

    beforeAll(() => client.check());
    afterAll(async () => {
      try {
        for (const o of await all(client.list())) await client.delete(o.key);
        expect(await all(client.list())).toEqual([]);
      } finally {
        client.close();
      }
    });

    // Small pages, so that listing continues past the first.
    suite('in the bucket', () => inS3(run, { ...BUDGET.s3, page: 3 }));

    it('keeps other objects and the largest file', async () => {
      const key = 'journal/deletions.jsonl';
      expect(await client.get(key)).toBeNull();
      await client.put(key, Buffer.from('{"a":1}\n'));
      await client.put(key, Buffer.from('{"a":2}\n'));
      expect((await client.get(key))?.toString()).toBe('{"a":2}\n');
      await client.delete(key);
      await client.delete(key);
      expect(await client.get(key)).toBeNull();

      const b = inS3(run, BUDGET.s3).folder('one');
      const big = randomBytes(BUDGET.s3.objectBytes);
      const h = await b.put(big);
      expect((await b.get(h))?.equals(big)).toBe(true);
      await b.delete(h);
    });

    it('links to an object', async () => {
      const b = inS3(run, BUDGET.s3).folder('one');
      const h = await b.put('linked');
      const res = await fetch(b.link(h, 60, 'text/plain')!);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/plain');
      expect(await res.text()).toBe('linked');
      await b.delete(h);
    });

    it('serves through the app', async () => {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([k]) => /^(ZOLVERY_S3_|AWS_)/.test(k)),
      );
      let hash = '';
      const app = await testServer(
        [
          defineFeature({
            name: 'serving',
            async setup({ blobs, route }) {
              const files = blobs('files');
              hash = await files.put('served');
              route('GET /api/files/:hash', async ({ params }) => {
                const file = await files.file(params.hash);
                return file ? new Reply(file, {}) : new Reply('', {}, 404);
              });
            },
          }),
        ],
        {
          dataDir: dir,
          env: { ...env, ZOLVERY_STORAGE: 's3', ZOLVERY_S3_PREFIX: `${run.prefix}app` },
        },
      );
      try {
        expect(await (await fetch(`${app.url}/api/files/${hash}`)).text()).toBe('served');
        expect((await fetch(`${app.url}/api/files/${sha256('no')}`)).status).toBe(404);
      } finally {
        await app.close();
      }
    });
  });
