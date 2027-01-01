import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { type IncomingHttpHeaders, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { frameDocument, manifestFor } from '@aprovan/patchwork/frame';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Actor, can, FRAME_CACHE, GUEST } from 'zolvery/platform';
import { ExecError } from 'zolvery/runtime';
import { defineFeature, order } from './app';
import { fakeIssuer } from './auth';
import { builtCatalog, type Catalog } from './catalog';
import { BUDGET, loadConfig } from './config';
import { evict, fileBody, IMMUTABLE, Reply } from './http';
import { createRulesQueue, inProcess } from './queue';
import { StoreError } from './store';
import { testServer } from './testing';

const ada: Actor = { id: 'ada', name: 'Ada', maker: true, moderator: false };
let s: Awaited<ReturnType<typeof testServer>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

const echo = defineFeature({
  name: 'echo',
  migrations: ['CREATE TABLE echo (v TEXT PRIMARY KEY)'],
  setup(app) {
    app.route('GET /api/echo/:v', ({ params }) => params);
    app.route(
      'POST /api/echo',
      async ({ body }) => {
        const { v } = await body();
        await app.store.run('INSERT INTO echo (v) VALUES (?)', v);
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

  it('admits to being a development server only in development', async () => {
    s = await testServer([]);
    expect((await s.call('/api/session')).body.dev).toBe(true);
    await s.close();
    s = await testServer([], {
      env: { ZOLVERY_DEV: '', NODE_ENV: 'production', ORIGIN: 'https://example.test' },
    });
    const { status, body } = await s.call('/api/session');
    expect(status).toBe(200);
    expect(body).not.toHaveProperty('dev');
  });

  it('checks health now and then and answers 503 while the store is busy', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen: string[] = [];
    s = await testServer(
      [
        defineFeature({
          name: 'busy',
          setup(app) {
            app.route('GET /api/busy', () => {
              throw new StoreError('conflict', 'Taken');
            });
          },
        }),
      ],
      { db: { onQuery: (sql) => seen.push(sql) } },
    );
    await s.call('/health');
    await s.call('/health');
    expect(seen.filter((q) => q === 'SELECT 1 AS ok')).toHaveLength(1);
    expect((await s.call('/api/busy')).status).toBe(503);
    vi.restoreAllMocks();
  });

  it('skips a tick while the last one still runs', async () => {
    let runs = 0;
    let finish = () => {};
    s = await testServer([
      defineFeature({
        name: 'ticks',
        setup(app) {
          app.every(5, () => {
            runs++;
            return new Promise<void>((r) => {
              finish = r;
            });
          });
        },
      }),
    ]);
    await new Promise((r) => setTimeout(r, 50));
    expect(runs).toBe(1);
    finish();
    await vi.waitFor(() => expect(runs).toBe(2));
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
          const hash = await app.blobs('files').put('hello');
          const file = (await app.blobs('files').file(hash))!;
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

  describe('frames', () => {
    const doc = frameDocument({
      runtime: '0;',
      code: '',
      manifest: manifestFor('t'),
      cache: true,
    });
    // Stored by the frame that came before Patchwork.
    const earlier = {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy':
        "sandbox allow-scripts; default-src 'none'; script-src 'sha256-LKJrixLSFuIeCz4+fNOqA28bUGXRXmMuA5lI702hV6c='; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      'cache-control': IMMUTABLE,
    };
    const OLD = 'a'.repeat(32);
    const BAD = 'b'.repeat(32);
    const frames: Record<string, Record<string, string>> = {
      [doc.hash]: doc.headers,
      [OLD]: earlier,
      [BAD]: { 'content-type': 'text/html', 'content-security-policy': 'default-src *' },
    };
    const catalog: Catalog = {
      list: async () => [],
      get: async () => null,
      rules: async () => null,
      frame: async (h) => (frames[h] ? { html: doc.html, headers: frames[h] } : null),
      icon: async () => null,
    };
    let dir = '';
    afterEach(async () => {
      await s?.close();
      s = undefined;
      if (dir) await rm(dir, { recursive: true, force: true });
      dir = '';
      vi.restoreAllMocks();
    });
    async function start(env: NodeJS.ProcessEnv = {}) {
      dir = await mkdtemp(join(tmpdir(), 'zolvery-'));
      await mkdir(join(dir, 'web'));
      await writeFile(join(dir, 'web/index.html'), 'app');
      s = await testServer([], { catalog, dataDir: dir, env });
      const url = s.url;
      return (path: string, host = 'app.test') =>
        new Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>((ok, no) =>
          request(url + path, { headers: { host } }, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body }));
          })
            .on('error', no)
            .end(),
        );
    }
    const policy = (r: { headers: IncomingHttpHeaders }) => r.headers['content-security-policy'];

    it('serves only sandboxed frames under /f/', async () => {
      const get = await start();
      expect((await get('/play/x')).body).toBe('app');
      for (const h of [doc.hash, OLD]) {
        const r = await get(`/f/${h}`);
        expect(policy(r)).toMatch(/^sandbox allow-scripts; .*frame-ancestors 'self'$/);
        expect(r.headers['cache-control']).toBe(IMMUTABLE);
        expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
        expect(policy(await get(`/f/${h}?embed=1`))).toMatch(/frame-ancestors \*$/);
      }
      for (const p of ['/f/', '/f/a/b', FRAME_CACHE, `${FRAME_CACHE}.js`])
        expect((await get(p)).status, p).toBe(404);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const bad = await get(`/f/${BAD}`);
      expect(bad.status).toBe(500);
      expect(bad.headers['content-type']).toMatch(/json/);
    });

    it('keeps the frame origin separate', async () => {
      const get = await start({ FRAME_ORIGIN: 'https://frames.test' });
      const there = (p: string) => get(p, 'frames.test');
      expect((await get(`/f/${doc.hash}`)).status).toBe(404);
      expect((await get(FRAME_CACHE)).status).toBe(404);
      expect(policy(await get('/'))).toContain('frame-src https://frames.test;');
      for (const h of [doc.hash, OLD]) {
        const r = await there(`/f/${h}`);
        expect(r.body).toBe(doc.html);
        expect(policy(r)).toMatch(
          /^sandbox allow-scripts; .*frame-ancestors http:\/\/localhost:3700$/,
        );
        expect(r.headers['cross-origin-resource-policy']).toBe('cross-origin');
        expect(policy(await there(`/f/${h}?embed=1`))).toMatch(/frame-ancestors \*$/);
      }
      const cache = await there(FRAME_CACHE);
      expect(cache.status).toBe(200);
      expect(policy(cache)).toMatch(/frame-ancestors http:\/\/localhost:3700$/);
      expect((await there(`${FRAME_CACHE}.js`)).headers['content-type']).toMatch(/javascript/);
      for (const p of ['/', '/index.html', '/api/session', '/f', '/f/', '/f/a/b', '/f/../x'])
        expect((await there(p)).status, p).toBe(404);
    });

    it('refuses a frame origin that shares the host of the app', () => {
      const load = (FRAME_ORIGIN: string) =>
        loadConfig({ ORIGIN: 'https://zolvery.test', FRAME_ORIGIN });
      expect(load('https://frames.zolvery.test/').frameOrigin).toBe('https://frames.zolvery.test');
      expect(load('').frameOrigin).toBeNull();
      for (const o of ['https://zolvery.test', 'https://zolvery.test:443/', 'http://zolvery.test'])
        expect(() => load(o)).toThrow(/host of its own/);
      expect(() => load('http://frames.zolvery.test')).toThrow(/https/);
      expect(() => load('ftp://frames.zolvery.test')).toThrow(/FRAME_ORIGIN/);
    });
  });

  it('orders features and refuses dev mode in production', () => {
    const f = (name: string, after?: string[]) => defineFeature({ name, after, setup() {} });
    expect(order([f('a', ['b']), f('b')]).map((x) => x.name)).toEqual(['b', 'a']);
    expect(() => order([f('a', ['b']), f('b', ['a'])])).toThrow(/cycle/);
    expect(() =>
      loadConfig({ ZOLVERY_DEV: '1', NODE_ENV: 'production', ORIGIN: 'https://example.test' }),
    ).toThrow();
  });
});

describe('rules queue', () => {
  const opts = { queue: 2, waitMs: 1000, timeoutMs: 50, idleMs: 1000 };

  it('applies its limits and reports failures as ExecError', async () => {
    const q = createRulesQueue(
      () =>
        inProcess({
          run: (p) =>
            p === 'hang'
              ? new Promise(() => {})
              : p === 'slow'
                ? Promise.reject(new ExecError('budget', 'slow'))
                : p,
        }),
      opts,
    );
    expect(await q.run('ok', [])).toBe('ok');
    const slow = await q.run('slow', []).catch((e) => e);
    expect(slow).toBeInstanceOf(ExecError);
    expect(slow).toMatchObject({ kind: 'budget', message: 'slow' });
    const all = await Promise.allSettled(['hang', 'a', 'b', 'c'].map((p) => q.run(p, [])));
    expect(all).toMatchObject([
      { reason: { kind: 'engine' } },
      { value: 'a' },
      { value: 'b' },
      { reason: { kind: 'busy' } },
    ]);
    expect((all[3] as PromiseRejectedResult).reason).toBeInstanceOf(ExecError);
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

it('gives a changed icon of the same version a new address', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'zolvery-'));
  const v = 'c'.repeat(32);
  await mkdir(join(dir, v));
  const built = { slug: 'one', version: v, icon: `/g/${v}/icon`, iconType: 'image/svg+xml' };
  await writeFile(join(dir, 'index.json'), JSON.stringify([{ ...built, frame: `/f/${v}` }]));
  const serve = async (svg: string) => {
    await s?.close();
    await writeFile(join(dir, v, 'icon'), svg);
    evict(join(dir, v, 'icon'));
    s = await testServer([], { catalog: await builtCatalog(dir, null) });
    const { icon } = (await s.call('/api/games/one')).body;
    expect((await s.call('/api/games')).body[0].icon).toBe(icon);
    return icon as string;
  };
  const get = async (path: string) => {
    const res = await fetch(s!.url + path);
    return [await res.text(), res.headers.get('cache-control')];
  };
  try {
    const first = await serve('<svg id="1"/>');
    expect(first).toMatch(new RegExp(`^/g/${v}/icon/[0-9a-f]{16}$`));
    expect(await get(first)).toEqual(['<svg id="1"/>', IMMUTABLE]);
    expect(await serve('<svg id="1"/>')).toBe(first);
    const next = await serve('<svg id="2"/>');
    expect(next).not.toBe(first);
    expect(await get(next)).toEqual(['<svg id="2"/>', IMMUTABLE]);
    for (const old of [first, `/g/${v}/icon`])
      expect(await get(old)).toEqual(['<svg id="2"/>', 'no-cache']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
