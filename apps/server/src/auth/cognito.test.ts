import { generateKeyPairSync, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { BUDGET } from '../core/config';
import { JOURNAL_FILE } from '../core/journal';
import { testServer } from '../core/testing';
import { cognitoConfig, cognitoIssuer, REFUSALS, UnverifiedEmail } from './cognito';
import { hash, token } from './players';
import { auth, cookieFrom, visit } from './testing';

const env = {
  ZOLVERY_DEV: '',
  ORIGIN: 'https://zolvery.com',
  COGNITO_POOL_ID: 'us-east-2_Pool1',
  COGNITO_CLIENT_ID: 'client1234567890',
  COGNITO_DOMAIN: 'https://z.auth.us-east-2.amazoncognito.com',
};
const config = cognitoConfig(env)!;
const iss = `https://cognito-idp.us-east-2.amazonaws.com/${config.poolId}`;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };

const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(over: object = {}, header: object = { alg: 'RS256', kid: 'k1' }) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${enc(header)}.${enc({
    iss,
    aud: config.clientId,
    token_use: 'id',
    sub: 'sub-1',
    email: 'Ada@Example.com',
    email_verified: true,
    nonce: 'n',
    iat: now,
    exp: now + 600,
    ...over,
  })}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`;
}

function fakeCognito() {
  const state = {
    token: jwt(),
    calls: [] as { url: string; body: string; headers: any }[],
    deleteStatus: 200,
    deleteType: undefined as string | undefined,
    /** Answers to DeleteUser that come before `deleteStatus`. */
    flaky: [] as number[],
  };
  const http = (async (url: string, init: RequestInit = {}) => {
    state.calls.push({ url, body: String(init.body ?? ''), headers: init.headers });
    if (url.endsWith('/jwks.json')) return Response.json({ keys: [jwk] });
    if (url.endsWith('/oauth2/token'))
      return Response.json({ id_token: state.token, access_token: 'access' });
    const status = state.flaky.shift() ?? state.deleteStatus;
    if (status === 0) throw new TypeError('fetch failed');
    return Response.json({ __type: state.deleteType }, { status });
  }) as typeof fetch;
  return { state, http };
}

const ask = { code: 'c', verifier: 'v', redirectUri: 'https://zolvery.com/cb', nonce: 'n' };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('reads settings strictly', () => {
  expect(cognitoConfig({})).toBeNull();
  expect(() => cognitoConfig({ COGNITO_POOL_ID: config.poolId })).toThrow(/all of/);
  expect(() => cognitoConfig({ ...env, COGNITO_DOMAIN: 'http://x.test' })).toThrow(/DOMAIN/);
  expect(cognitoConfig({ ...env, COGNITO_DOMAIN: 'auth.zolvery.com' })!.domain).toBe(
    'https://auth.zolvery.com',
  );
});

it('exchanges a code with PKCE and caches keys', async () => {
  const { state, http } = fakeCognito();
  const issuer = cognitoIssuer(config, http);
  const url = new URL(issuer.authorizeUrl({ ...ask, state: 's', challenge: 'ch' }));
  expect(url.origin + url.pathname).toBe(`${config.domain}/oauth2/authorize`);
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    response_type: 'code',
    scope: 'openid email',
    code_challenge: 'ch',
    code_challenge_method: 'S256',
    nonce: 'n',
  });
  expect(await issuer.exchange(ask)).toMatchObject({
    subject: 'us-east-2_Pool1:sub-1',
    email: 'Ada@Example.com',
    remove: undefined,
  });
  expect(new URLSearchParams(state.calls[0].body).get('code_verifier')).toBe('v');
  await issuer.exchange(ask);
  expect(state.calls.filter((c) => c.url.endsWith('jwks.json'))).toHaveLength(1);
});

it('rejects bad ID tokens', async () => {
  const { state, http } = fakeCognito();
  const issuer = cognitoIssuer(config, http);
  const [h, , sig] = jwt().split('.');
  const bad = [
    jwt({ iss: 'https://cognito-idp.us-east-2.amazonaws.com/us-east-2_Other' }),
    jwt({ aud: 'someoneelse' }),
    jwt({ token_use: 'access' }),
    jwt({ exp: 1000 }),
    jwt({ nonce: 'other' }),
    jwt({}, { alg: 'none', kid: 'k1' }),
    jwt({}, { alg: 'RS256', kid: 'k2' }),
    `${h}.${jwt({ sub: 'evil' }).split('.')[1]}.${sig}`,
    'garbage',
  ];
  for (const t of bad) {
    state.token = t;
    await expect(issuer.exchange(ask)).rejects.toThrow();
  }
  state.token = jwt({ email_verified: false });
  await expect(issuer.exchange(ask)).rejects.toBeInstanceOf(UnverifiedEmail);
  state.token = jwt({ iss: iss.replace('cognito-idp', 'issuer-cognito-idp') });
  await expect(issuer.exchange(ask)).resolves.toBeTruthy();
});

it('signs in, signs out, and deletes through the server', async () => {
  const real = globalThis.fetch;
  const { state, http } = fakeCognito();
  vi.stubGlobal('fetch', (u: any, i: any) =>
    String(u).startsWith('http://127.0.0.1') ? real(u, i) : http(u, i),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const s = await testServer([auth], { env });

  const go = async (res: Response, to: string, cookie = '') => {
    const q = new URL(to).searchParams;
    expect(q.get('redirect_uri')).toBe('https://zolvery.com/api/auth/callback');
    state.token = jwt({ nonce: q.get('nonce') });
    const done = await visit(
      s,
      `/api/auth/callback?code=c&state=${q.get('state')}`,
      `${cookieFrom(res, 'flow')}; ${cookie}`,
    );
    const sent = new URLSearchParams(state.calls.findLast((c) => c.url.endsWith('/token'))!.body);
    expect(sent.get('redirect_uri')).toBe('https://zolvery.com/api/auth/callback');
    expect(hash(sent.get('code_verifier')!)).toBe(q.get('code_challenge'));
    return done;
  };
  const login = async () => {
    const res = await visit(s, '/api/auth/signin');
    const done = await go(res, res.headers.get('location')!);
    expect(done.headers.getSetCookie().join()).toMatch(/__Host-zolvery_session=.*Secure/);
    return cookieFrom(done, 'session')!;
  };
  const remove = async (cookie: string) => {
    const res = await real(`${s.url}/api/account/delete`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    });
    const { to } = await res.json();
    const q = new URL(to).searchParams;
    expect(q.get('scope')).toContain('aws.cognito.signin.user.admin');
    expect(q.get('prompt')).toBe('login');
    return (await go(res, to, cookie)).headers.get('location');
  };

  try {
    let cookie = await login();
    const me = (await s.call('/api/account', undefined, { cookie })).body;
    expect(me.email).toBe('ada@example.com');
    expect(me.name).toMatch(/^Player \d+$/);
    const out = await s.call('/api/auth/signout', {}, { cookie });
    expect(new URL(out.body.to).searchParams.get('logout_uri')).toBe('https://zolvery.com/');

    cookie = await login();
    expect(await remove(cookie)).toBe('/signin?done=deleted');
    expect(state.calls.at(-1)).toMatchObject({
      url: 'https://cognito-idp.us-east-2.amazonaws.com/',
      body: '{"AccessToken":"access"}',
    });
    cookie = await login();
    state.deleteStatus = 400;
    expect(await remove(cookie)).toBe('/signin?done=partial');

    // Signing in again leads back to finishing, without a new account.
    const again = async (path: string) => {
      const res = await visit(s, path);
      return (await go(res, res.headers.get('location')!)).headers.get('location');
    };
    expect(await again('/api/auth/signin')).toBe('/signin?done=partial');
    expect(s.app.store.all('SELECT id FROM players')).toEqual([]);
    expect(await again('/api/auth/finish')).toBe('/signin?done=partial');
    state.deleteStatus = 200;
    expect(await again('/api/auth/finish')).toBe('/signin?done=deleted');
    expect(await readFile(join(s.app.config.dataDir, JOURNAL_FILE), 'utf8')).not.toContain('sub-1');

    // The same link never touches an account that wasn't deleted.
    cookie = await login();
    const calls = state.calls.length;
    expect(await again('/api/auth/finish')).toBe('/signin?error=settled');
    expect(state.calls.slice(calls).some((c) => c.body.includes('AccessToken'))).toBe(false);
    expect((await s.call('/api/account', undefined, { cookie })).status).toBe(200);
  } finally {
    await s.close();
  }
});

it('tries again when removing a user fails for a moment', async () => {
  const { state, http } = fakeCognito();
  const { remove } = await cognitoIssuer(config, http).exchange({ ...ask, remove: true });
  const tries = async () => {
    const before = state.calls.length;
    const ok = await remove!().then(
      () => true,
      () => false,
    );
    return [ok, state.calls.length - before];
  };
  state.flaky = [500, 0];
  expect(await tries()).toEqual([true, 3]);
  state.deleteStatus = 400;
  state.deleteType = 'TooManyRequestsException';
  expect(await tries()).toEqual([false, BUDGET.auth.removeTries]);
  state.deleteType = 'NotAuthorizedException';
  expect(await tries()).toEqual([false, 1]);
  state.flaky = [0];
  state.deleteType = 'UserNotFoundException';
  expect(await tries()).toEqual([true, 2]);
});

it('retries once through Google after linking and keeps the purpose', async () => {
  const real = globalThis.fetch;
  const { state, http } = fakeCognito();
  vi.stubGlobal('fetch', (u: any, i: any) =>
    String(u).startsWith('http://127.0.0.1') ? real(u, i) : http(u, i),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const s = await testServer([auth], { env });
  type Trip = { q: URLSearchParams; flow: string };
  const trip = (res: Response, to = res.headers.get('location')!): Trip => ({
    q: new URL(to).searchParams,
    flow: cookieFrom(res, 'flow')!,
  });
  const back = (t: Trip, answer: Record<string, string>, cookie = '') => {
    state.token = jwt({ nonce: t.q.get('nonce') });
    const q = new URLSearchParams({ state: t.q.get('state')!, ...answer });
    return visit(s, `/api/auth/callback?${q}`, `${t.flow}; ${cookie}`);
  };
  const clash = {
    error: 'invalid_request',
    error_description: 'Already found an entry for username google_123 ',
  };
  const retry = async (t: Trip, cookie = '') => {
    expect(t.q.has('identity_provider')).toBe(false);
    const res = await back(t, clash, cookie);
    expect(res.headers.getSetCookie()).toHaveLength(1);
    const again = trip(res);
    expect(again.q.get('identity_provider')).toBe('Google');
    for (const k of ['state', 'nonce', 'code_challenge'])
      expect(again.q.get(k)).not.toBe(t.q.get(k));
    for (const k of ['scope', 'prompt', 'login_hint', 'redirect_uri'])
      expect(again.q.get(k)).toBe(t.q.get(k));
    return again;
  };
  const where = async (r: Promise<Response>) => (await r).headers.get('location');
  const signin = async (cookie = '') =>
    trip(await visit(s, '/api/auth/signin?next=/games', cookie));

  try {
    const first = await signin();
    const again = await retry(first);
    expect(await where(back(again, clash))).toBe('/signin?error=failed&next=%2Fgames');
    expect(await where(back(first, { error: 'access_denied' }))).toContain('error=cancelled');
    const refused = (text: string) =>
      where(
        back(first, {
          error: 'invalid_request',
          error_description: `PreSignUp failed with error ${text}. `,
        }),
      );
    expect(await refused(REFUSALS.unlinked)).toContain('error=unlinked');
    expect(await refused(REFUSALS.unverified)).toContain('error=unverified');
    expect(await refused('something else')).toContain('error=failed');

    // A guest keeps their id.
    const now = Date.now();
    const guest = token();
    s.app.store.run(
      `INSERT INTO players (id, subject, email, name, name_key, named, created, guest)
       VALUES ('g1', 'guest:g1', '', 'Gus', '~g1', 1, ?, ?)`,
      now,
      now + 3600_000,
    );
    s.app.store.run('INSERT INTO sessions VALUES (?, ?, ?)', hash(guest), 'g1', now + 3600_000);
    const asGuest = `__Host-zolvery_session=${guest}`;
    const done = await back(await retry(await signin(asGuest), asGuest), { code: 'c' }, asGuest);
    expect(done.headers.get('location')).toBe('/games');
    expect(s.app.store.all('SELECT id, subject FROM players')).toEqual([
      { id: 'g1', subject: 'us-east-2_Pool1:sub-1' },
    ]);
    const cookie = cookieFrom(done, 'session')!;

    // Deletion stays a deletion.
    const res = await real(`${s.url}/api/account/delete`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    });
    const removal = trip(res, (await res.json()).to);
    expect(removal.q.get('login_hint')).toBe('ada@example.com');
    expect(await where(back(removal, clash))).toBe('/signin?error=expired');
    const removalAgain = await retry(removal, cookie);
    expect(await where(back(removalAgain, clash, cookie))).toBe('/account?error=failed');
    state.deleteStatus = 400;
    expect(await where(back(removalAgain, { code: 'c' }, cookie))).toBe('/signin?done=partial');

    state.deleteStatus = 200;
    const finish = await retry(trip(await visit(s, '/api/auth/finish')));
    expect(finish.q.get('scope')).toContain('aws.cognito.signin.user.admin');
    expect(await where(back(finish, { code: 'c' }))).toBe('/signin?done=deleted');
    expect(s.app.store.all('SELECT id FROM players')).toEqual([]);
  } finally {
    await s.close();
  }
});
