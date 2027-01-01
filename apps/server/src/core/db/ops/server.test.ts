// The server opening its data through `openData()`.
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { migrateRemote } from '../../../../../../deploy/backup';
import { auth, cookieFrom, signIn, visit } from '../../../auth/testing';
import { defineFeature } from '../../app';
import { JOURNAL_FILE } from '../../journal';
import routes from '../../routes';
import { fakeS3 } from '../../storage/testing';
import { DB_FILE } from '../../store';
import { testServer } from '../../testing';
import { postgresAdapter } from '../postgres';
import { MARKER, type Placement, s3Mirror, scopesOf, serverPlacement } from '../remote';
import { remote, remoteOptions } from '../testing';
import { standIn } from './testing';

const LOCAL: Placement = { db: null, files: null };
let root: string;
const closers: (() => unknown)[] = [];
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'serve-'));
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  await rm(root, { recursive: true, force: true });
});

async function serve(placement: Placement, dir = 'data') {
  const s = await testServer([auth], { dataDir: join(root, dir), placement });
  closers.push(() => s.close());
  return s;
}

async function deleteAccount(s: Awaited<ReturnType<typeof serve>>) {
  const a = await signIn(s, 'ada');
  const res = await fetch(`${s.url}/api/account/delete`, {
    method: 'POST',
    headers: { ...a.headers, 'content-type': 'application/json' },
    body: '{}',
  });
  const { to } = await res.json();
  await visit(s, to, `${cookieFrom(res, 'flow')}; ${a.cookie}`);
  expect((await s.call('/api/account', undefined, a.headers)).status).toBe(401);
  return a.id;
}

it('reads remote settings only once remote storage is on', () => {
  const env = {
    ZOLVERY_DB: 'dsql',
    ZOLVERY_DSQL_ENDPOINT: 'abc123.dsql.us-east-2.on.aws',
    AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
    AWS_SECRET_ACCESS_KEY: 'secret',
  };
  expect(serverPlacement(env, false)).toEqual(LOCAL);
  expect(serverPlacement(env, true).db).toMatchObject({ flavor: 'dsql', schema: 'zolvery' });
  expect(serverPlacement({}, true)).toEqual(LOCAL);
});

it('keeps local data in DATA_DIR', async () => {
  await deleteAccount(await serve(LOCAL));
  expect(existsSync(join(root, 'data', DB_FILE))).toBe(true);
  expect(existsSync(join(root, 'data', JOURNAL_FILE))).toBe(true);
  expect(existsSync(join(root, 'data', MARKER))).toBe(false);
});

it.skipIf(remote() === 'dsql')('serves from remote storage and mirrors deletions', async () => {
  const s3 = await fakeS3();
  closers.push(() => s3.close());
  let db: Placement['db'];
  if (remote()) {
    const o = await remoteOptions();
    db = o;
    closers.push(async () => {
      const a = postgresAdapter({ ...o, schema: 'public', connections: 1 });
      await a.query(`DROP SCHEMA ${o.schema} CASCADE`, [], false);
      await a.close();
    });
  } else {
    const s = standIn(join(root, 'remote.db'));
    db = s.db;
    closers.push(s.close);
  }
  const placement: Placement = { db, files: s3.config };
  const dataDir = join(root, 'data');
  await expect(serve(placement)).rejects.toThrow(/no schema/);
  await migrateRemote(dataDir, { placement, scopes: scopesOf([routes, auth]) }, true);

  const broken = defineFeature({
    name: 'broken',
    after: ['auth'],
    setup() {
      throw new Error('broken setup');
    },
  });
  await expect(testServer([auth, broken], { dataDir, placement })).rejects.toThrow(/broken/);

  const s = await serve(placement);
  expect((await s.call('/health')).status).toBe(200);
  await s.app.blobs('published').put('rules');
  expect(existsSync(join(dataDir, 'published'))).toBe(false);
  const id = await deleteAccount(s);
  await closers.pop()!();

  const mirror = s3Mirror(s3.config);
  expect((await mirror.read())?.toString()).toContain(id);
  mirror.close();
  expect(existsSync(join(dataDir, DB_FILE))).toBe(false);
  await expect(serve(LOCAL)).rejects.toThrow(/remote storage/);

  // A replacement host gets the journal back.
  await serve(placement, 'other');
  expect(existsSync(join(root, 'other', JOURNAL_FILE))).toBe(true);
});
