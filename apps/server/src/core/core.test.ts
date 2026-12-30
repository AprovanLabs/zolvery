import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Actor, can, GUEST } from 'zolvery/platform';
import { defineFeature, order } from './app';
import { fakeIssuer } from './auth';
import { BUDGET, loadConfig } from './config';
import { fileBody, IMMUTABLE, Reply } from './http';
import { createRulesQueue } from './queue';
import { openBlobs, openStore } from './store';
import { testServer } from './testing';

const ada: Actor = { id: 'ada', name: 'Ada', maker: true, moderator: false };
let s: Awaited<ReturnType<typeof testServer>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

const echo = defineFeature({
  name: 'echo',
  migrations: ['CREATE TABLE echo (v TEXT)'],
  setup(app) {
    app.route('GET /api/echo/:v', ({ params }) => params);
    app.route(
      'POST /api/echo',
      async ({ body }) => {
        const { v } = await body();
        app.store.run('INSERT INTO echo VALUES (?)', v);
        return { v };
      },
      { bodyBytes: 100 },
    );
    app.route('POST /api/make', () => ({ ok: true }), { allow: 'game.create' });
  },
});

describe('server', () => {
  it('answers health and routes', async () => {
    s = await testServer([echo]);
    expect(await s.call('/health')).toEqual({ status: 200, body: { ok: true } });
    expect((await s.call('/api/session')).body.actor).toEqual(GUEST);
    expect((await s.call('/api/echo/a%20b')).body).toEqual({ v: 'a b' });
    expect((await s.call('/api/echo', { v: 'x' })).body).toEqual({ v: 'x' });
    expect((await s.call('/api/nope')).status).toBe(404);
    expect((await s.call('/api/games/nope')).status).toBe(404);
    expect(s.server.maxConnections).toBe(BUDGET.connections);
  });

  it('enforces permissions, size, and origin', async () => {
    s = await testServer([echo]);
    expect((await s.call('/api/make', {})).status).toBe(401);
    expect((await s.call('/api/echo', { v: 'x'.repeat(200) })).status).toBe(413);
    expect((await s.call('/api/echo', { v: 'x' }, { origin: 'https://evil.test' })).status).toBe(
      403,
    );
    s.app.identify = () => ({ ...ada, maker: false });
    expect((await s.call('/api/make', {})).status).toBe(403);
    s.app.identify = () => ada;
    expect((await s.call('/api/make', {})).status).toBe(200);
  });

  it('serves files', async () => {
    s = await testServer([
      defineFeature({
        name: 'files',
        async setup(app) {
          const hash = await app.blobs.put('hello');
          const file = (await app.blobs.file(hash))!;
          app.route('GET /cached', () => new Reply(file, { 'cache-control': IMMUTABLE }));
          app.route(
            'GET /streamed',
            async () => new Reply((await fileBody(file.path, false))!, {}),
          );
        },
      }),
    ]);
    for (const path of ['/cached', '/cached', '/streamed']) {
      expect(await (await fetch(s.url + path)).text()).toBe('hello');
      const head = await fetch(s.url + path, { method: 'HEAD' });
      expect(head.headers.get('content-length')).toBe('5');
    }
  });

  it('keeps the frame origin separate', async () => {
    s = await testServer([], { env: { FRAME_ORIGIN: 'https://frames.test' } });
    expect((await s.call(`/f/${'0'.repeat(32)}`)).status).toBe(404);
  });

  it('orders features and refuses dev mode in production', () => {
    const f = (name: string, after?: string[]) => defineFeature({ name, after, setup() {} });
    expect(order([f('a', ['b']), f('b')]).map((x) => x.name)).toEqual(['b', 'a']);
    expect(() => order([f('a', ['b']), f('b', ['a'])])).toThrow(/cycle/);
    expect(() => loadConfig({ ZOLVERY_DEV: '1', NODE_ENV: 'production' })).toThrow();
  });
});

describe('store', () => {
  it('migrates once and rolls back', () => {
    const db = openStore(':memory:');
    db.migrate('x', ['CREATE TABLE t (v)']);
    db.migrate('x', ['CREATE TABLE t (v)', 'INSERT INTO t VALUES (1)']);
    expect(() =>
      db.tx(() => {
        db.run('INSERT INTO t VALUES (2)');
        throw new Error('no');
      }),
    ).toThrow('no');
    expect(db.all('SELECT v FROM t')).toEqual([{ v: 1 }]);
    expect(() => db.migrate('x', [])).toThrow(/newer/);
    db.close();
  });

  it('stores blobs by hash', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'blobs-'));
    const blobs = openBlobs(dir);
    const h = await blobs.put('hello');
    expect((await blobs.get(h))?.toString()).toBe('hello');
    expect(await blobs.get('../etc/passwd')).toBeNull();
    await rm(dir, { recursive: true });
  });
});

describe('rules queue', () => {
  const opts = { queue: 2, waitMs: 1000, killMs: 50, idleMs: 1000 };

  it('runs one job at a time and sheds load', async () => {
    let active = 0;
    let peak = 0;
    const q = createRulesQueue(
      () => ({
        async run(p) {
          peak = Math.max(peak, ++active);
          await new Promise((r) => setTimeout(r, 5));
          active--;
          return p;
        },
        abort() {},
        kill() {},
      }),
      opts,
    );
    const all = await Promise.allSettled(['a', 'b', 'c', 'd'].map((p) => q.run(p, [])));
    expect(peak).toBe(1);
    expect(all.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
    q.close();
  });

  it('kills a stuck worker and starts another', async () => {
    let spawned = 0;
    const q = createRulesQueue(() => {
      spawned++;
      let stop = () => {};
      return {
        run: (p) =>
          p === 'hang'
            ? new Promise((_, no) => (stop = () => no(new Error('x'))))
            : Promise.resolve(p),
        abort: () => stop(),
        kill() {},
      };
    }, opts);
    await expect(q.run('hang', [])).rejects.toThrow();
    expect(await q.run('ok', [])).toBe('ok');
    expect(spawned).toBe(2);
    q.close();
  });
});

it('applies permissions', async () => {
  const mod = { ...ada, id: 'mod', moderator: true };
  expect(can(GUEST, 'game.play')).toBe(true);
  expect(can(GUEST, 'game.rank')).toBe(false);
  expect(can(ada, 'game.edit', { ownerId: 'ada' })).toBe(true);
  expect(can(mod, 'game.edit', { ownerId: 'ada' })).toBe(false);
  expect(can(mod, 'moderate')).toBe(true);
  expect(can(GUEST, 'game.view', { hidden: true })).toBe(false);
  expect(
    (await fakeIssuer().exchange({ code: 'ada', verifier: '', redirectUri: '' })).subject,
  ).toBe('fake:ada');
});
