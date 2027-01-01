// Runs copying and backups on Postgres or Aurora DSQL. With ZOLVERY_S3_* settings
// on DSQL, files go to that bucket under a prefix of this run's own.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { s3ConfigOf } from '../../storage';
import { type S3Config, s3Client } from '../../storage/s3';
import { all, fakeS3 } from '../../storage/testing';
import { postgresAdapter } from '../postgres';
import { emptySchema, featureScopes, remote, remoteOptions } from '../testing';
import { legacyRoundTrip, opsSuite, rebuildRoundTrip } from './suite';

async function database(slot: number) {
  const db = await remoteOptions(slot);
  const clear = async (last: boolean) => {
    const a = postgresAdapter({ ...db, connections: 1 });
    try {
      await emptySchema(a);
      if (last && db.flavor === 'postgres')
        await a.query(`DROP SCHEMA ${db.schema} CASCADE`, [], false);
    } finally {
      await a.close();
    }
  };
  if (db.flavor === 'dsql') await clear(false);
  return { db, drop: () => clear(true) };
}

async function bucket(): Promise<{ files: S3Config; drop(): Promise<void> }> {
  const live = process.env.ZOLVERY_TEST_S3 === '1';
  if (!live && !(remote() === 'dsql' && process.env.ZOLVERY_S3_BUCKET)) {
    const s3 = await fakeS3(50);
    return { files: s3.config, drop: async () => void (await s3.close()) };
  }
  const base = s3ConfigOf({ ...process.env, ZOLVERY_STORAGE: 's3' })!;
  const files = {
    ...base,
    prefix: `${base.prefix}zolvery-test-${randomBytes(6).toString('hex')}/`,
  };
  const client = s3Client(files);
  await client.check();
  return {
    files,
    async drop() {
      try {
        for (const o of await all(client.list())) await client.delete(o.key);
        expect(await all(client.list())).toEqual([]);
      } finally {
        client.close();
      }
    },
  };
}

const kind = remote();
describe.runIf(kind)(`on ${kind ?? 'a remote database'}`, () => {
  if (!kind) return it('is skipped', () => {});
  // Building the whole schema on DSQL has taken over nine minutes.
  const ms = kind === 'dsql' ? 40 * 60_000 : 60_000;
  // `pnpm test:dsql` builds every feature once already, so there a few will do.
  const few = kind === 'dsql' && process.env.ZOLVERY_TEST_S3 !== '1';
  opsSuite(
    kind,
    async () => {
      const b = await bucket();
      const d = await database(0);
      return {
        db: d.db,
        files: b.files,
        drop: async () => {
          try {
            await d.drop();
          } finally {
            await b.drop();
          }
        },
      };
    },
    async () => (few ? (await featureScopes()).slice(0, 3) : featureScopes()),
    { ms },
  );

  it.for([
    ['restores an archive from before remote storage', legacyRoundTrip],
    ['rebuilds a newer schema only when asked', rebuildRoundTrip],
  ] as const)('%s', { timeout: ms }, async ([, trip]) => {
    const root = await mkdtemp(join(tmpdir(), 'legacy-'));
    const d = await database(0);
    try {
      await trip(root, d.db);
    } finally {
      await d.drop();
      await rm(root, { recursive: true, force: true });
    }
  });
});
