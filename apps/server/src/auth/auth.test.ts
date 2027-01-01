import { afterEach, describe, expect, it, vi } from 'vitest';
import { GUEST, nameProblem, safeNext, TERMS_VERSION } from 'zolvery/platform';
import { createApp, defineFeature, PLAYERS, type Players } from '../core/app';
import { BUDGET, loadConfig } from '../core/config';
import { HttpError } from '../core/http';
import { forgetLookups } from '../core/shared';
import { openStore, StoreError } from '../core/store';
import { testServer } from '../core/testing';
import { MIGRATIONS } from './players';
import { auth, cookieFrom, rewrite, signIn, visit } from './testing';

let s: Awaited<ReturnType<typeof testServer>>;
afterEach(async () => {
  await s?.close();
  s = undefined!;
  vi.restoreAllMocks();
});

const stateOf = (url: string) => new URL(url, 'http://x').searchParams.get('state')!;

async function start(next = '/') {
  const res = await visit(s, `/api/auth/signin?next=${encodeURIComponent(next)}`);
  return { state: stateOf(res.headers.get('location')!), flow: cookieFrom(res, 'flow')! };
}
const finish = (f: { state: string; flow: string }, query = 'code=ada', extra = '') =>
  visit(s, `/api/auth/callback?state=${f.state}&${query}`, `${f.flow}; ${extra}`);

describe('sign-in', () => {
  it('creates a player and a hashed session', async () => {
    s = await testServer([auth]);
    expect((await s.call('/api/session')).body.signIn).toBe(true);
    const res = await finish(await start('/play/chess'));
    expect(res.headers.get('location')).toBe('/welcome?next=%2Fplay%2Fchess');
    const set = res.headers.getSetCookie().find((c) => c.startsWith('zolvery_session'))!;
    expect(set).toMatch(/HttpOnly; SameSite=Lax/);
    const cookie = cookieFrom(res, 'session')!;
    const stored = (await s.app.store.get<{ hash: string }>('SELECT hash FROM sessions'))!.hash;
    expect(cookie).not.toContain(stored);

    const me = (await s.call('/api/account', undefined, { cookie })).body;
    expect(me).toMatchObject({ name: 'ada', email: 'ada@example.test', named: false });
    await s.call('/api/account/terms', { version: TERMS_VERSION }, { cookie });
    await s.call('/api/account/name', { name: 'Ada' }, { cookie });
    const again = await finish(await start('/play/chess'));
    expect(again.headers.get('location')).toBe('/play/chess');

    const out = await s.call('/api/auth/signout', {}, { cookie });
    expect(out.body).toEqual({ to: '/' });
    expect((await s.call('/api/session', undefined, { cookie })).body.actor).toEqual(GUEST);
  });

  it('rejects forged, cancelled, and failed callbacks', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    s = await testServer([auth]);
    const f = await start();
    const where = async (r: Promise<Response>) => (await r).headers.get('location');
    expect(await where(finish({ ...f, state: 'other' }))).toBe('/signin?error=expired');
    expect(await where(finish({ ...f, flow: '' }))).toBe('/signin?error=expired');
    expect(await where(finish({ ...f, flow: f.flow.replace('=', '=x') }))).toBe(
      '/signin?error=expired',
    );
    expect(await where(finish(f, 'error=access_denied'))).toBe('/signin?error=cancelled');
    expect(await where(finish(f, 'code=NOPE'))).toBe('/signin?error=failed');
    expect(await s.app.store.all('SELECT * FROM players')).toEqual([]);
  });

  it('expires and caps sessions', async () => {
    s = await testServer([auth]);
    const a = await signIn(s, 'ada');
    for (let i = 0; i < BUDGET.auth.sessionsPerPlayer; i++) await finish(await start());
    expect(await s.app.store.all('SELECT * FROM sessions')).toHaveLength(
      BUDGET.auth.sessionsPerPlayer,
    );
    expect((await s.call('/api/account', undefined, a.headers)).status).toBe(401);
    // A session opened in the same millisecond as the rest is kept.
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] });
    try {
      for (let i = 0; i < BUDGET.auth.sessionsPerPlayer + 3; i++) {
        const c = await signIn(s, 'ada', { terms: false });
        expect((await s.call('/api/account', undefined, c.headers)).status).toBe(200);
      }
    } finally {
      vi.useRealTimers();
    }
    const b = await signIn(s, 'bob');
    await rewrite(s, 'UPDATE sessions SET expires = 0');
    expect((await s.call('/api/account', undefined, b.headers)).status).toBe(401);
  });

  it('only returns to paths inside the app', () => {
    expect(safeNext('/play/a?b=1#c')).toBe('/play/a?b=1#c');
    for (const bad of [
      '//evil.test',
      '/\\evil.test',
      'https://evil.test',
      '/.//evil.test',
      '/\t/x',
      '/api/auth/signin',
      5,
    ])
      expect(safeNext(bad)).toBe('/');
  });
});

describe('fake issuer guard', () => {
  it('refuses production-like settings', () => {
    const dev = (env: NodeJS.ProcessEnv) => () => loadConfig({ ZOLVERY_DEV: '1', ...env });
    expect(dev({})).not.toThrow();
    expect(dev({ NODE_ENV: 'Production' })).toThrow(/production/);
    expect(dev({ ORIGIN: 'https://zolvery.com' })).toThrow(/ORIGIN/);
    expect(dev({ ORIGIN: 'http://zolvery.com' })).toThrow(/ORIGIN/);
    expect(dev({ HOST: '0.0.0.0' })).toThrow(/HOST/);
    expect(dev({ COGNITO_POOL_ID: 'us-east-2_abc' })).toThrow(/COGNITO/);
  });

  it('refuses a hand-built config and a real database', async () => {
    const config = loadConfig({ ZOLVERY_DEV: '1', DATA_DIR: '/tmp/zolvery-guard' });
    const over = { catalog: {} as any, store: openStore(':memory:') };
    await expect(
      createApp({ ...config, origin: 'https://zolvery.com' }, [auth], over),
    ).rejects.toThrow(/ORIGIN/);
    await over.store.migrate('auth', MIGRATIONS);
    await over.store.run(
      "INSERT INTO players (id, subject, email, name, name_key, created) VALUES ('1', 'pool:1', 'a@b.c', 'Al', 'al', 0)",
    );
    await expect(createApp(config, [auth], over)).rejects.toThrow(/real accounts/);
  });

  it('refuses proxied requests', async () => {
    s = await testServer([auth]);
    const a = await signIn(s, 'ada');
    const proxied = { ...a.headers, 'x-forwarded-for': '203.0.113.9' };
    expect((await s.call('/api/auth/signin', undefined, proxied)).status).toBe(403);
    expect((await s.call('/api/session', undefined, proxied)).body.actor).toEqual(GUEST);
  });

  it('is off by default', async () => {
    s = await testServer([auth], { env: { ZOLVERY_DEV: '' } });
    expect(s.app.issuer).toBeNull();
    expect((await s.call('/api/session')).body.signIn).toBe(false);
    const res = await visit(s, '/api/auth/signin');
    expect(res.headers.get('location')).toBe('/signin?error=unavailable');
  });
});

describe('profiles', () => {
  it('validates names and hides email', async () => {
    s = await testServer([auth]);
    const a = await signIn(s, 'ada');
    const b = await signIn(s, 'bob');
    const rename = (name: unknown) => s.call('/api/account/name', { name }, b.headers);
    expect((await rename('  ADA ')).status).toBe(409);
    expect((await rename('x')).status).toBe(400);
    expect((await rename('<b>hi</b>')).status).toBe(400);
    expect((await rename('Zolvery Team')).status).toBe(400);
    expect((await rename(7)).status).toBe(400);
    expect((await s.call('/api/account/name', null, b.headers)).status).toBe(400);
    expect((await rename('  Zoë   Q ')).body.name).toBe('Zoë Q');
    expect((await rename('zoë q')).status).toBe(200);
    expect(nameProblem('李小龍')).toBeNull();
    expect(nameProblem('a\u200db')).not.toBeNull();

    const pub = (await s.call(`/api/players/${a.id}`)).body;
    expect(pub).toEqual({ id: a.id, name: 'ada', maker: false, joined: expect.any(Number) });
    expect((await s.call('/api/players/nobody')).status).toBe(404);
    expect((await s.call('/api/account/name', { name: 'Eve' })).status).toBe(401);
    const svc = s.app.services.get(PLAYERS);
    expect([...(await svc.names([a.id, b.id, 'nobody'])).values()].sort()).toEqual([
      'ada',
      'zoë q',
    ]);
  });
});

describe('makers', () => {
  it('bootstraps only the first moderator', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    s = await testServer([auth], { env: { ZOLVERY_MODERATOR: 'Boss@example.test' } });
    expect((await signIn(s, 'ada')).actor.moderator).toBe(false);
    expect((await signIn(s, 'boss')).actor).toMatchObject({ moderator: true, maker: true });
    await s.close();

    s = await testServer([auth], { env: { ZOLVERY_MODERATOR: 'boss@example.test' } });
    await signIn(s, 'ada', { moderator: true });
    expect((await signIn(s, 'boss')).actor.moderator).toBe(false);
  });

  it('promotes an existing player at startup', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    s = await testServer([auth]);
    const a = await signIn(s, 'ada');
    const starts: (() => unknown)[] = [];
    await auth.setup({
      ...s.app,
      config: { ...s.app.config, env: { ZOLVERY_MODERATOR: 'ada@example.test' } },
      services: { ...s.app.services, provide() {} },
      route() {},
      onStart: (fn) => void starts.push(fn),
    });
    for (const fn of starts) await fn();
    forgetLookups(s.app.store);
    expect((await s.call('/api/session', undefined, a.headers)).body.actor.moderator).toBe(true);
  });

  it('invites once, cancels, and removes', async () => {
    s = await testServer([auth]);
    const mod = await signIn(s, 'mod', { moderator: true, maker: true });
    const a = await signIn(s, 'ada');
    const b = await signIn(s, 'bob');
    expect((await s.call('/api/invites', {}, a.headers)).status).toBe(403);
    expect((await s.call('/api/invites')).status).toBe(401);

    const { token } = (await s.call('/api/invites', { note: 'For Ada' }, mod.headers)).body;
    expect((await s.call('/api/invites/check', { token })).status).toBe(200);
    expect((await s.call('/api/invites/accept', { token })).status).toBe(401);
    expect((await s.call('/api/invites/accept', { token }, mod.headers)).status).toBe(403);
    expect((await s.call('/api/invites/accept', { token }, a.headers)).body.maker).toBe(true);
    expect((await s.call('/api/invites/accept', { token }, b.headers)).status).toBe(404);

    const second = (await s.call('/api/invites', { note: 'Bob' }, mod.headers)).body;
    const list = (await s.call('/api/invites', undefined, mod.headers)).body;
    expect(list.invites.map((i: any) => i.note)).toEqual(['Bob']);
    expect(list.makers.map((m: any) => m.name)).toEqual(['ada', 'mod']);
    await s.call(`/api/invites/${second.invite.id}/cancel`, {}, mod.headers);
    expect((await s.call('/api/invites/check', { token: second.token })).status).toBe(404);

    const third = (await s.call('/api/invites', {}, mod.headers)).body;
    await s.app.store.run('UPDATE invites SET expires = 0');
    expect((await s.call('/api/invites/accept', { token: third.token }, b.headers)).status).toBe(
      404,
    );

    expect((await s.call(`/api/makers/${a.id}/remove`, {}, mod.headers)).status).toBe(200);
    expect((await s.call('/api/session', undefined, a.headers)).body.actor.maker).toBe(false);
    expect((await s.call(`/api/makers/${mod.id}/remove`, {}, mod.headers)).status).toBe(400);
  });
});

describe('deletion', () => {
  async function setup() {
    let svc!: Players;
    s = await testServer([
      auth,
      defineFeature({
        name: 'scores',
        after: ['auth'],
        migrations: [
          'CREATE TABLE scores (player TEXT PRIMARY KEY)',
          'CREATE TABLE linked (player TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE)',
        ],
        setup(app) {
          svc = app.services.get(PLAYERS);
        },
      }),
    ]);
    return svc;
  }
  async function begin(cookie: string) {
    const res = await fetch(`${s.url}/api/account/delete`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    });
    const { to } = await res.json();
    return { to, state: stateOf(to), flow: cookieFrom(res, 'flow')! };
  }

  it('runs hooks and removes the player', async () => {
    const svc = await setup();
    const a = await signIn(s, 'ada');
    const b = await signIn(s, 'bob');
    for (const id of [a.id, b.id]) {
      await s.app.store.run('INSERT INTO scores (player) VALUES (?)', id);
      await s.app.store.run('INSERT INTO linked (player) VALUES (?)', id);
    }
    const seen: unknown[] = [];
    const forget = vi.fn();
    s.app.rankings.set('points', { async apply() {}, list: async () => [], forget });
    svc.onDelete(async (id) => {
      await s.app.store.run('DELETE FROM scores WHERE player = ?', id);
      return async () => {
        seen.push(await svc.get(id));
      };
    });
    const f = await begin(a.cookie);
    expect((await finish(f, 'code=bob', a.cookie)).headers.get('location')).toBe(
      '/account?error=mismatch',
    );
    expect((await finish(f, 'code=ada', b.cookie)).headers.get('location')).toBe(
      '/signin?error=expired',
    );
    expect(await svc.get(a.id)).not.toBeNull();

    const res = await visit(s, f.to, `${f.flow}; ${a.cookie}`);
    expect(res.headers.get('location')).toBe('/signin?done=deleted');
    expect(seen).toEqual([null]);
    // A retried transaction calls it again.
    expect(forget).toHaveBeenCalledWith(a.id);
    expect(new Set(forget.mock.calls.flat())).toEqual(new Set([a.id]));
    for (const t of ['scores', 'linked', 'sessions'])
      expect(await s.app.store.all(`SELECT player FROM ${t}`)).toEqual([{ player: b.id }]);
  });

  it('deletes in stages when one transaction is too large', async () => {
    const svc = await setup();
    const a = await signIn(s, 'ada');
    await s.app.store.run('INSERT INTO scores (player) VALUES (?)', a.id);
    const drained: string[] = [];
    svc.onDelete(
      async (id) => {
        if (await s.app.store.get('SELECT player FROM scores WHERE player = ?', id))
          throw new StoreError('limit', 'Too many rows');
      },
      {
        drain: async (id) => {
          drained.push(id);
          expect(await s.app.store.all('SELECT player FROM sessions')).toEqual([]);
          await s.app.store.run('DELETE FROM scores WHERE player = ?', id);
        },
      },
    );
    const f = await begin(a.cookie);
    const res = await visit(s, f.to, `${f.flow}; ${a.cookie}`);
    expect(res.headers.get('location')).toBe('/signin?done=deleted');
    expect(drained).toEqual([a.id]);
    expect(await svc.get(a.id)).toBeNull();
  });

  it('keeps everything when a hook fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const svc = await setup();
    const a = await signIn(s, 'ada');
    await s.app.store.run('INSERT INTO scores (player) VALUES (?)', a.id);
    const after = vi.fn();
    svc.onDelete(async () => {
      await s.app.store.run('DELETE FROM scores');
      return after;
    });
    svc.onDelete(async () => {
      throw new HttpError(409, 'Busy');
    });
    const f = await begin(a.cookie);
    const res = await visit(s, f.to, `${f.flow}; ${a.cookie}`);
    expect(res.headers.get('location')).toBe('/account?error=undeleted');
    expect(after).not.toHaveBeenCalled();
    expect(await s.app.store.all('SELECT * FROM scores')).toHaveLength(1);
    expect(await svc.get(a.id)).not.toBeNull();
  });
});

it('limits sign-ins from one address', async () => {
  s = await testServer([auth], { limitClients: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const f = await start();
  const held: (() => void)[] = [];
  let calls = 0;
  s.app.issuer = {
    ...s.app.issuer!,
    exchange: () => {
      calls++;
      return new Promise((_, no) => held.push(() => no(new Error('no'))));
    },
  };
  const outcome = async () => (await finish(f)).headers.get('location');
  const waiting = Array.from({ length: BUDGET.auth.exchangesPerClient }, outcome);
  await vi.waitFor(() => expect(held).toHaveLength(BUDGET.auth.exchangesPerClient));
  expect(await outcome()).toContain('error=busy');
  for (const go of held) go();
  for (const o of await Promise.all(waiting)) expect(o).toContain('error=failed');

  s.app.issuer = {
    ...s.app.issuer,
    exchange: async () => {
      calls++;
      throw new Error('no');
    },
  };
  for (let i = 0; i < BUDGET.client.signIns; i++) await outcome();
  expect(await outcome()).toContain('error=busy');
  expect(calls).toBe(BUDGET.client.signIns - 1);
});
