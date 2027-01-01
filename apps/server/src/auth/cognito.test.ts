import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { HANDOFF } from 'zolvery/platform';
import { PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { JOURNAL_FILE } from '../core/journal';
import { testServer } from '../core/testing';
import privacy from '../privacy';
import { APPLE, appleConfig, appleRelease } from './apple';
import {
  adminCredentials,
  cognitoConfig,
  cognitoIssuer,
  REFUSALS,
  signInProviders,
  UnverifiedEmail,
} from './cognito';
import { HANDOFF_MS } from './flow';
import { hash, token } from './players';
import { auth, cookieFrom, rewrite, visit } from './testing';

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
    users: [
      { Username: 'signinwithapple_001.abc.1', Attributes: [{ Name: 'sub', Value: 'sub-1' }] },
    ],
  };
  const http = (async (url: string, init: RequestInit = {}) => {
    state.calls.push({ url, body: String(init.body ?? ''), headers: init.headers });
    if (url.endsWith('/jwks.json')) return Response.json({ keys: [jwk] });
    if (url.endsWith('/oauth2/token'))
      return Response.json({ id_token: state.token, access_token: 'access' });
    const status = state.flaky.shift() ?? state.deleteStatus;
    if (status === 0) throw new TypeError('fetch failed');
    if (status === 200 && String(init.body).includes('Filter'))
      return Response.json({ Users: state.users });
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
    expect(await s.app.store.all('SELECT id FROM players')).toEqual([]);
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

const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const appleEnv = {
  APPLE_TEAM_ID: 'TEAM123456',
  APPLE_SIGNIN_CLIENT_ID: 'com.example.signin',
  APPLE_SIGNIN_KEY_ID: 'KEY1234567',
  APPLE_SIGNIN_PRIVATE_KEY: ec.privateKey
    .export({ format: 'der', type: 'pkcs8' })
    .toString('base64'),
};
const SOCIAL = 'social1234567890';
const socialEnv = {
  ...env,
  ...appleEnv,
  COGNITO_SOCIAL_CLIENT_ID: SOCIAL,
  SIGN_IN_PROVIDERS: 'google,apple',
};
const OLD_APP = 'Mozilla/5.0 Mobile/15E148 ZolveryApp/1';
const APP = `Mozilla/5.0 Mobile/15E148 ZolveryApp/2 ${HANDOFF.agent}`;
const linked = { identities: [{ providerName: 'SignInWithApple', userId: '001.abc.1' }] };

function fakeApple() {
  const state = {
    claims: {} as Record<string, unknown>,
    revokeStatus: 200,
    calls: [] as { path: string; body: URLSearchParams }[],
  };
  const http = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    state.calls.push({ path, body: new URLSearchParams(String(init.body)) });
    if (path === '/auth/revoke') return new Response('', { status: state.revokeStatus });
    const claims = {
      iss: APPLE,
      aud: appleEnv.APPLE_SIGNIN_CLIENT_ID,
      sub: '001.abc.1',
      exp: Math.floor(Date.now() / 1000) + 600,
      nonce: 'n',
      ...state.claims,
    };
    return Response.json({
      id_token: `${enc({})}.${enc(claims)}.sig`,
      refresh_token: 'refresh',
      access_token: 'short',
    });
  }) as typeof fetch;
  return { state, http };
}

it('reads provider settings strictly', async () => {
  expect(signInProviders()).toEqual([]);
  expect(signInProviders('Google, apple')).toEqual(['apple', 'google']);
  expect(() => signInProviders('facebook')).toThrow(/SIGN_IN_PROVIDERS/);
  expect(() => cognitoConfig({ ...env, COGNITO_SOCIAL_CLIENT_ID: config.clientId })).toThrow(
    /second client/,
  );
  expect(appleConfig({ APPLE_TEAM_ID: 'TEAM123456' })).toBeNull();
  expect(() => appleConfig({ ...appleEnv, APPLE_TEAM_ID: '' })).toThrow(/APPLE_TEAM_ID/);
  expect(() => appleConfig({ ...appleEnv, APPLE_SIGNIN_KEY_ID: '' })).toThrow(/all of/);
  expect(() => appleConfig({ ...appleEnv, APPLE_SIGNIN_PRIVATE_KEY: 'nope' })).toThrow(/\.p8/);
  await expect(testServer([auth], { env: { ...env, SIGN_IN_PROVIDERS: 'apple' } })).rejects.toThrow(
    /COGNITO_SOCIAL_CLIENT_ID/,
  );
  await expect(
    testServer([auth], {
      env: { ...env, COGNITO_SOCIAL_CLIENT_ID: SOCIAL, SIGN_IN_PROVIDERS: 'apple' },
    }),
  ).rejects.toThrow(/APPLE_SIGNIN_/);
});

it('uses the second client only while providers are on', async () => {
  const { state, http } = fakeCognito();
  const both = cognitoConfig(socialEnv)!;
  const client = (i: ReturnType<typeof cognitoIssuer>, plain?: boolean) =>
    new URL(i.authorizeUrl({ ...ask, state: 's', challenge: 'c', plain })).searchParams.get(
      'client_id',
    );
  expect(client(cognitoIssuer(both, http))).toBe(config.clientId);
  const on = cognitoIssuer(both, http, { providers: ['apple'] });
  expect(client(on)).toBe(SOCIAL);
  expect(client(on, true)).toBe(config.clientId);
  await expect(on.exchange(ask)).rejects.toThrow(/another use/);
  await on.exchange({ ...ask, plain: true });
  state.token = jwt({ aud: SOCIAL });
  await on.exchange(ask);
  expect(new URLSearchParams(state.calls.at(-1)!.body).get('client_id')).toBe(SOCIAL);
});

it('finds the Apple account behind a user being deleted', async () => {
  const { state, http } = fakeCognito();
  const seen: string[] = [];
  const apple = (id: string) => {
    seen.push(id);
    return appleRelease(appleConfig(appleEnv)!)(id);
  };
  const issuer = cognitoIssuer(config, http, { apple });
  const needs = async (claims: object, remove = true) => {
    state.token = jwt(claims);
    return !!(await issuer.exchange({ ...ask, remove })).release;
  };
  expect(await needs(linked)).toBe(true);
  expect(await needs({ 'cognito:username': 'signinwithapple_002.def' })).toBe(true);
  expect(await needs(linked, false)).toBe(false);
  expect(await needs({ identities: [{ providerName: 'Google', userId: '1' }] })).toBe(false);
  expect(await needs({ 'cognito:username': 'sub-1' })).toBe(false);
  expect(seen).toEqual(['001.abc.1', '002.def']);
});

it('revokes the token of the same Apple account', async () => {
  const { state, http } = fakeApple();
  const release = appleRelease(appleConfig(appleEnv)!, http)('001.ABC.1');
  const q = new URL(release.authorizeUrl({ ...ask, state: 's' })).searchParams;
  expect(Object.fromEntries(q)).toEqual({
    client_id: 'com.example.signin',
    redirect_uri: ask.redirectUri,
    response_type: 'code',
    response_mode: 'query',
    state: 's',
    nonce: 'n',
  });
  const end = (await release.exchange(ask))!;
  const [h, p, sig] = state.calls[0].body.get('client_secret')!.split('.');
  const read = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString());
  expect(read(h)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
  expect(read(p)).toMatchObject({ iss: 'TEAM123456', aud: APPLE, sub: 'com.example.signin' });
  const key = { key: ec.publicKey, dsaEncoding: 'ieee-p1363' as const };
  expect(verify('sha256', Buffer.from(`${h}.${p}`), key, Buffer.from(sig, 'base64url'))).toBe(true);
  expect(state.calls).toHaveLength(1);
  await end();
  expect(state.calls[1].path).toBe('/auth/revoke');
  expect(state.calls[1].body.get('token')).toBe('refresh');
  expect(state.calls[1].body.get('token_type_hint')).toBe('refresh_token');
  state.revokeStatus = 400;
  await expect(end()).rejects.toThrow(/revocation answered 400/);

  for (const claims of [
    { iss: 'x' },
    { aud: 'x' },
    { exp: 1 },
    { nonce: 'x' },
    { nonce: undefined },
  ]) {
    state.claims = claims;
    await expect(release.exchange(ask)).rejects.toThrow(/Apple ID token/);
  }
  state.claims = { nonce: undefined, nonce_supported: false };
  expect(await release.exchange(ask)).toBeTypeOf('function');
  state.claims = { sub: 'someone-else' };
  expect(await release.exchange(ask)).toBeNull();
});

type Trip = { q: URLSearchParams; flow: string; to: URL };

async function socialServer(settings: NodeJS.ProcessEnv = socialEnv) {
  const real = globalThis.fetch;
  const cognito = fakeCognito();
  const apple = fakeApple();
  const order: string[] = [];
  vi.stubGlobal('fetch', (u: any, i: any) => {
    const url = String(u);
    if (url.startsWith('http://127.0.0.1')) return real(u, i);
    if (url.endsWith('/auth/revoke')) order.push('apple');
    if (String(i?.body).includes('AccessToken')) order.push('cognito');
    if (String(i?.body).includes('Username')) order.push('admin');
    return (url.startsWith(APPLE) ? apple.http : cognito.http)(u, i);
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const s = await testServer([auth, privacy], { env: settings });
  let claims: object = {};
  const get = (path: string, cookie = '', agent = '') =>
    real(s.url + path, { redirect: 'manual', headers: { cookie, 'user-agent': agent } });
  const post = async (path: string, cookie: string, agent = '') => {
    const res = await real(s.url + path, {
      method: 'POST',
      headers: { cookie, 'user-agent': agent, 'content-type': 'application/json' },
      body: '{}',
    });
    return { res, to: (await res.json()).to as string };
  };
  const trip = (res: Response, to = res.headers.get('location')!): Trip => ({
    to: new URL(to),
    q: new URL(to).searchParams,
    flow: cookieFrom(res, 'flow')!,
  });
  const back = (t: Trip, answer: Record<string, string> = { code: 'c' }, cookie = '') => {
    cognito.state.token = jwt({ nonce: t.q.get('nonce'), aud: t.q.get('client_id'), ...claims });
    apple.state.claims = { ...apple.state.claims, nonce: t.q.get('nonce') };
    const q = new URLSearchParams({ state: t.q.get('state')!, ...answer });
    return visit(s, `/api/auth/callback?${q}`, `${t.flow}; ${cookie}`);
  };
  const where = async (r: Promise<Response>) => (await r).headers.get('location')!;
  const signin = async (cookie = '', agent = '') =>
    trip(await get('/api/auth/signin?next=/games', cookie, agent));
  const removal = async (cookie: string, agent = '') => {
    const { res, to } = await post('/api/account/delete', cookie, agent);
    return trip(res, to);
  };
  const login = async () => cookieFrom(await back(await signin()), 'session')!;
  /** Plays the phone app's part up to the open sheet. */
  const sheet = async (start: string) => {
    expect(start.startsWith(`${HANDOFF.start}?ticket=`)).toBe(true);
    const verifier = token();
    const t = trip(await get(`${start}&challenge=${hash(verifier)}`));
    const collect = (res: Response, cookie = '', v = verifier) => {
      const to = new URL(res.headers.get('location')!);
      expect(`${to.protocol}//${to.host}`).toBe(HANDOFF.callback);
      expect(cookieFrom(res, 'session')).toBeUndefined();
      const code = to.searchParams.get('code')!;
      expect(code).toMatch(/^[\w-]{43}$/);
      return get(`${HANDOFF.finish}?${new URLSearchParams({ code, verifier: v })}`, cookie, APP);
    };
    return { t, collect };
  };
  const providers = async (agent = '') =>
    (await (await get('/api/session', '', agent)).json()).providers;
  const players = () => s.app.store.all('SELECT id, subject FROM players');
  return {
    s,
    cognito: cognito.state,
    apple: apple.state,
    order,
    get,
    post,
    trip,
    back,
    where,
    signin,
    removal,
    login,
    sheet,
    providers,
    players,
    as: (c: object) => {
      claims = c;
    },
  };
}

it('retries once through the provider after linking and keeps the purpose', async () => {
  const w = await socialServer();
  const clash = {
    error: 'invalid_request',
    error_description: 'Already found an entry for username google_123 ',
  };
  const retry = async (t: Trip, cookie = '') => {
    expect(t.q.has('identity_provider')).toBe(false);
    const res = await w.back(t, clash, cookie);
    expect(res.headers.getSetCookie()).toHaveLength(1);
    const again = w.trip(res);
    expect(again.q.get('identity_provider')).toBe('Google');
    for (const k of ['state', 'nonce', 'code_challenge'])
      expect(again.q.get(k)).not.toBe(t.q.get(k));
    for (const k of ['client_id', 'scope', 'prompt', 'login_hint', 'redirect_uri'])
      expect(again.q.get(k)).toBe(t.q.get(k));
    return again;
  };
  try {
    const first = await w.signin();
    const again = await retry(first);
    expect(await w.where(w.back(again, clash))).toBe('/signin?error=failed&next=%2Fgames');
    expect(await w.where(w.back(first, { error: 'access_denied' }))).toContain('error=cancelled');
    const refused = (text: string) =>
      w.where(
        w.back(first, {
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
    await rewrite(
      w.s,
      `INSERT INTO players (id, subject, email, name, name_key, named, created, guest)
       VALUES ('g1', 'guest:g1', '', 'Gus', '~g1', 1, ?, ?)`,
      now,
      now + 3600_000,
    );
    await rewrite(
      w.s,
      'INSERT INTO sessions (hash, player, expires) VALUES (?, ?, ?)',
      hash(guest),
      'g1',
      now + 3600_000,
    );
    const asGuest = `__Host-zolvery_session=${guest}`;
    const done = await w.back(await retry(await w.signin(asGuest), asGuest), undefined, asGuest);
    expect(done.headers.get('location')).toBe('/games');
    expect(await w.players()).toEqual([{ id: 'g1', subject: 'us-east-2_Pool1:sub-1' }]);
    const cookie = cookieFrom(done, 'session')!;

    // Deletion stays a deletion.
    const removal = await w.removal(cookie);
    expect(removal.q.get('login_hint')).toBe('ada@example.com');
    expect(await w.where(w.back(removal, clash))).toBe('/signin?error=expired');
    const removalAgain = await retry(removal, cookie);
    expect(await w.where(w.back(removalAgain, clash, cookie))).toBe('/account?error=failed');
    w.cognito.deleteStatus = 400;
    expect(await w.where(w.back(removalAgain, undefined, cookie))).toBe('/signin?done=partial');
    w.cognito.deleteStatus = 200;
    const finish = await retry(w.trip(await w.get('/api/auth/finish')));
    expect(finish.q.get('scope')).toContain('aws.cognito.signin.user.admin');
    expect(await w.where(w.back(finish))).toBe('/signin?done=deleted');
  } finally {
    await w.s.close();
  }
});

it('keeps outside providers from app builds that cannot hand off', async () => {
  const w = await socialServer();
  try {
    expect(await w.providers()).toEqual(['apple', 'google']);
    expect(await w.providers(APP)).toEqual(['apple', 'google']);
    for (const agent of [OLD_APP, `${OLD_APP} ${HANDOFF.agent}0`]) {
      expect(await w.providers(agent)).toBeUndefined();
      const t = await w.signin('', agent);
      expect(t.q.get('client_id')).toBe(config.clientId);
      const clash = {
        error: 'invalid_request',
        error_description: 'Already found an entry for username google_1',
      };
      expect(await w.where(w.back(t, clash))).toContain('error=failed');
      const cookie = cookieFrom(await w.back(t), 'session')!;
      const removal = await w.removal(cookie, agent);
      expect(removal.q.get('client_id')).toBe(config.clientId);
      expect(await w.where(w.back(removal, undefined, cookie))).toBe('/signin?done=deleted');
      const finish = w.trip(await w.get('/api/auth/finish', '', agent));
      expect(finish.q.get('client_id')).toBe(config.clientId);
    }
  } finally {
    await w.s.close();
  }
});

it.each([
  ['on', 'apple,google'],
  ['off', ''],
])('deletes an Apple-linked account in an older app with providers %s', async (_, on) => {
  const w = await socialServer({ ...socialEnv, SIGN_IN_PROVIDERS: on });
  const left = '/signin?done=deleted&left=apple';
  w.as(linked);
  try {
    const cookie = await w.login();
    const removal = () => w.removal(cookie, OLD_APP);
    const finish = async () => w.trip(await w.get('/api/auth/finish', '', OLD_APP));
    w.as({ ...linked, sub: 'sub-2' });
    expect(await w.where(w.back(await removal(), undefined, cookie))).toBe(
      '/account?error=mismatch',
    );
    w.as(linked);
    expect(await w.where(w.back(await finish()))).toBe('/signin?error=settled');
    expect(await w.players()).toHaveLength(1);

    const t = await removal();
    expect(t.q.get('client_id')).toBe(config.clientId);
    expect(t.q.get('prompt')).toBe('login');
    expect(await w.where(w.back(t, undefined, cookie))).toBe(left);
    expect(await w.players()).toEqual([]);
    expect(w.order).toEqual(['cognito']);

    const again = await w.login();
    w.cognito.deleteStatus = 400;
    expect(await w.where(w.back(await w.removal(again, OLD_APP), undefined, again))).toBe(
      '/signin?done=partial',
    );
    w.cognito.deleteStatus = 200;
    expect(await w.where(w.back(await finish()))).toBe(left);
    expect(w.apple.calls).toEqual([]);
  } finally {
    await w.s.close();
  }
});

it('revokes Apple before removing the user, and only for the same account', async () => {
  const w = await socialServer();
  w.as(linked);
  try {
    const cookie = await w.login();
    const detour = async () => {
      const res = await w.back(await w.removal(cookie), undefined, cookie);
      expect(res.headers.getSetCookie()).toHaveLength(1);
      const t = w.trip(res);
      expect(t.to.origin).toBe(APPLE);
      return t;
    };
    w.as({ ...linked, sub: 'sub-2' });
    expect(await w.where(w.back(await w.removal(cookie), undefined, cookie))).toBe(
      '/account?error=mismatch',
    );
    w.as(linked);
    expect(await w.where(w.back(w.trip(await w.get('/api/auth/finish'))))).toBe(
      '/signin?error=settled',
    );
    const cancelled = await detour();
    expect(await w.where(w.back(cancelled, { error: 'user_cancelled_authorize' }, cookie))).toBe(
      '/account?error=cancelled',
    );
    expect(await w.where(w.back(cancelled, undefined, cookie))).toBe('/account?error=expired');
    w.apple.claims = { sub: 'other' };
    expect(await w.where(w.back(await detour(), undefined, cookie))).toBe(
      '/account?error=mismatch',
    );
    w.apple.claims = {};
    expect(await w.where(w.back(await detour()))).toBe('/signin?error=expired');
    expect(await w.players()).toHaveLength(1);
    expect(w.order).toEqual([]);

    // A failed revocation leaves the Cognito user, so finishing tries again.
    w.apple.revokeStatus = 400;
    expect(await w.where(w.back(await detour(), undefined, cookie))).toBe('/signin?done=partial');
    expect(w.order).toEqual(['apple']);
    w.apple.revokeStatus = 200;
    const again = w.trip(await w.back(w.trip(await w.get('/api/auth/finish'))));
    expect(await w.where(w.back(again))).toBe('/signin?done=deleted');
    expect(w.order).toEqual(['apple', 'apple', 'cognito']);
  } finally {
    await w.s.close();
  }
});

it('hands sign-in and deletion to the phone app and back', async () => {
  const w = await socialServer();
  w.as(linked);
  const start = (cookie = '') => w.where(w.get('/api/auth/signin?next=/games', cookie, APP));
  const expired = '/signin?error=expired';
  try {
    const first = await start();
    for (const bad of [
      first,
      `${first}&challenge=short`,
      `${HANDOFF.start}?ticket=x&challenge=${token()}`,
    ])
      expect(await w.where(w.get(bad))).toBe(`${HANDOFF.callback}?error=expired`);

    const open = async () => {
      const h = await w.sheet(await start());
      expect(h.t.q.get('client_id')).toBe(SOCIAL);
      return { ...h, res: await w.back(h.t) };
    };
    let h = await open();
    expect(await w.where(h.collect(h.res, '', token()))).toBe(expired);
    expect(await w.where(h.collect(h.res))).toBe(expired);
    h = await open();
    expect(await w.where(h.collect(h.res, '__Host-zolvery_session=other'))).toBe(expired);
    h = await open();
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + HANDOFF_MS + 1);
    expect(await w.where(h.collect(h.res))).toBe(expired);
    later.mockRestore();
    expect(await w.players()).toEqual([]);

    const quit = await w.sheet(await start());
    expect(await w.where(quit.collect(await w.back(quit.t, { error: 'access_denied' })))).toBe(
      '/signin?error=cancelled&next=%2Fgames',
    );

    const retry = await w.sheet(await start());
    const again = w.trip(
      await w.back(retry.t, {
        error: 'invalid_request',
        error_description: 'Already found an entry for username signinwithapple_1',
      }),
    );
    expect(again.q.get('identity_provider')).toBe('SignInWithApple');
    const res = await w.back(again);
    const done = await retry.collect(res);
    expect(done.headers.get('location')).toBe('/welcome?next=%2Fgames');
    const cookie = cookieFrom(done, 'session')!;
    expect(await w.where(retry.collect(res))).toBe(expired);
    expect((await w.post('/api/auth/signout', cookie, APP)).to).toBe('/');

    h = await open();
    const next = cookieFrom(await h.collect(h.res), 'session')!;
    const removal = await w.sheet((await w.post('/api/account/delete', next, APP)).to);
    expect(removal.t.q.get('login_hint')).toBe('ada@example.com');
    const detour = w.trip(await w.back(removal.t));
    expect(detour.to.origin).toBe(APPLE);
    const back = await w.back(detour);
    expect(await w.players()).toHaveLength(1);
    const gone = await removal.collect(back, next);
    expect(gone.headers.get('location')).toBe('/signin?done=deleted');
    expect(cookieFrom(gone, 'session')).toBe('__Host-zolvery_session=');
    expect(w.order).toEqual(['apple', 'cognito']);
  } finally {
    await w.s.close();
  }
});

it('refuses a suspended account and lets its owner delete it through the phone app', async () => {
  const w = await socialServer();
  w.as(linked);
  try {
    await w.login();
    const early = await w.post('/api/auth/leave', '');
    expect(await w.where(w.back(w.trip(early.res, early.to)))).toBe('/signin?error=kept');
    const [{ id }] = (await w.players()) as { id: string }[];
    await w.s.app.services.get(PLAYERS).setSuspended(id, true);

    const h = await w.sheet(await w.where(w.get('/api/auth/signin', '', APP)));
    expect(await w.where(h.collect(await w.back(h.t)))).toMatch(
      /^\/signin\?error=suspended&until=\d+$/,
    );

    const out = await w.sheet((await w.post('/api/auth/leave', '', APP)).to);
    const detour = w.trip(await w.back(out.t));
    expect(detour.to.origin).toBe(APPLE);
    expect(await w.where(out.collect(await w.back(detour)))).toBe('/signin?done=deleted');
    expect(await w.players()).toEqual([]);
    expect(w.order).toEqual(['apple', 'cognito']);
  } finally {
    await w.s.close();
  }
});

const aws = { AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE', AWS_SECRET_ACCESS_KEY: 'secret' };
const adminEnv = { ...socialEnv, ...aws, COGNITO_ADMIN_DELETE: '1' };
async function expire(w: Awaited<ReturnType<typeof socialServer>>) {
  const [{ id }] = (await w.players()) as { id: string }[];
  const people = w.s.app.services.get(PLAYERS);
  await people.setSuspended(id, true);
  return people.removeSuspended(Date.now(), 10, 10);
}
const journalOf = (w: Awaited<ReturnType<typeof socialServer>>) =>
  readFile(join(w.s.app.config.dataDir, JOURNAL_FILE), 'utf8');

it('leaves the Cognito user of an expired suspension for its owner to remove', async () => {
  const w = await socialServer({ ...socialEnv, ...aws });
  w.as(linked);
  try {
    expect((await w.s.call('/api/privacy')).body.emailStays).toBe(true);
    await w.login();
    expect(await expire(w)).toBe(1);
    expect(await w.players()).toEqual([]);
    expect(w.order).toEqual([]);
    expect(await journalOf(w)).toContain('sub-1');
    expect(await w.where(w.back(await w.signin()))).toBe('/signin?done=partial');
    const detour = w.trip(await w.back(w.trip(await w.get('/api/auth/finish'))));
    expect(detour.to.origin).toBe(APPLE);
    expect(await w.where(w.back(detour))).toBe('/signin?done=deleted');
    expect(w.order).toEqual(['apple', 'cognito']);
  } finally {
    await w.s.close();
  }
});

it('removes the Cognito user of an expired suspension when allowed', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const w = await socialServer(adminEnv);
  w.as(linked);
  try {
    expect((await w.s.call('/api/privacy')).body.emailStays).toBeUndefined();
    await w.login();
    expect(await expire(w)).toBe(1);
    expect(w.order).toEqual(['admin']);
    expect(w.apple.calls).toEqual([]);
    expect(await journalOf(w)).not.toContain('sub-1');

    // A refusal leaves the user owed.
    await w.login();
    w.cognito.deleteStatus = 400;
    w.cognito.deleteType = 'AccessDeniedException';
    expect(await expire(w)).toBe(1);
    expect(await journalOf(w)).toContain('sub-1');
    expect(await w.where(w.back(await w.signin()))).toBe('/signin?done=partial');
  } finally {
    await w.s.close();
  }
});

it('leaves a failed removal to the owner who began it', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const w = await socialServer(adminEnv);
  w.as(linked);
  try {
    const cookie = await w.login();
    w.apple.revokeStatus = 400;
    const detour = w.trip(await w.back(await w.removal(cookie), undefined, cookie));
    expect(await w.where(w.back(detour, undefined, cookie))).toBe('/signin?done=partial');

    // Another account's automatic deletion runs the sweep.
    w.as({ sub: 'sub-2', email: 'bob@example.com' });
    w.cognito.users = [{ Username: 'bob', Attributes: [{ Name: 'sub', Value: 'sub-2' }] }];
    await w.login();
    expect(await expire(w)).toBe(1);
    expect(w.order).toEqual(['apple', 'admin']);
    expect(await journalOf(w)).toContain('sub-1');
    expect(await journalOf(w)).not.toContain('sub-2');

    w.as(linked);
    w.apple.revokeStatus = 200;
    const again = w.trip(await w.back(w.trip(await w.get('/api/auth/finish'))));
    expect(await w.where(w.back(again))).toBe('/signin?done=deleted');
    expect(w.order).toEqual(['apple', 'admin', 'apple', 'cognito']);
  } finally {
    await w.s.close();
  }
});

it('finds and removes a user by sub', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(adminCredentials(aws)).toBeNull();
  expect(adminCredentials({ COGNITO_ADMIN_DELETE: '1' })).toBeNull();
  expect(() => adminCredentials({ COGNITO_ADMIN_DELETE: 'yes' })).toThrow(/1 or 0/);
  const { state, http } = fakeCognito();
  expect(cognitoIssuer(config, http).forget).toBeUndefined();
  const forget = cognitoIssuer(config, http, { admin: adminCredentials(adminEnv) }).forget!;
  const subject = `${config.poolId}:sub-1`;

  await forget(subject);
  expect(state.calls.map((c) => [c.headers['x-amz-target'], JSON.parse(c.body)])).toEqual([
    [
      'AWSCognitoIdentityProviderService.ListUsers',
      { UserPoolId: config.poolId, Filter: 'sub = "sub-1"', Limit: 1 },
    ],
    [
      'AWSCognitoIdentityProviderService.AdminDeleteUser',
      { UserPoolId: config.poolId, Username: 'signinwithapple_001.abc.1' },
    ],
  ]);
  expect(state.calls[0].headers.authorization).toMatch(
    /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d+\/us-east-2\/cognito-idp\/aws4_request/,
  );

  await expect(forget(`${config.poolId}:sub-2`)).rejects.toThrow(/another user/);
  await expect(forget('us-east-2_Other:sub-1')).rejects.toThrow(/not in this user pool/);
  await expect(forget(`${config.poolId}:a"b`)).rejects.toThrow(/not in this user pool/);
  state.calls = [];
  state.users = [];
  await forget(subject);
  expect(state.calls).toHaveLength(1);
});

it('still hands deletion off after providers are turned off', async () => {
  const w = await socialServer({ ...socialEnv, SIGN_IN_PROVIDERS: '' });
  try {
    expect(await w.providers(APP)).toBeUndefined();
    expect((await w.signin('', APP)).q.get('client_id')).toBe(config.clientId);
    const cookie = await w.login();
    const h = await w.sheet((await w.post('/api/account/delete', cookie, APP)).to);
    expect(h.t.q.get('client_id')).toBe(config.clientId);
    expect(await w.where(h.collect(await w.back(h.t), cookie))).toBe('/signin?done=deleted');
  } finally {
    await w.s.close();
  }
});

it('always hands off sign-in on a custom domain', async () => {
  const own = 'https://auth.zolvery.com';
  const w = await socialServer({ ...env, COGNITO_DOMAIN: own });
  try {
    expect(await w.providers(APP)).toBeUndefined();
    expect((await w.signin()).to.origin).toBe(own);
    expect((await w.signin('', OLD_APP)).to.origin).toBe(own);
    const h = await w.sheet(await w.where(w.get('/api/auth/signin?next=/games', '', APP)));
    expect(h.t.to.origin).toBe(own);
    expect(h.t.q.get('client_id')).toBe(config.clientId);
    const cookie = cookieFrom(await h.collect(await w.back(h.t)), 'session')!;
    expect(cookie).toBeTruthy();
    await w.sheet((await w.post('/api/account/delete', cookie, APP)).to);
    expect((await w.post('/api/auth/signout', cookie, APP)).to).toBe('/');
  } finally {
    await w.s.close();
  }
});

it('offers the handoff in development when asked', async () => {
  const s = await testServer([auth], { env: { SIGN_IN_PROVIDERS: 'apple,google' } });
  try {
    const headers = { 'user-agent': APP };
    expect((await s.call('/api/session', undefined, headers)).body.providers).toHaveLength(2);
    const res = await fetch(`${s.url}/api/auth/signin`, { redirect: 'manual', headers });
    const verifier = token();
    const open = await visit(s, `${res.headers.get('location')}&challenge=${hash(verifier)}`);
    const state = new URL(open.headers.get('location')!, s.url).searchParams.get('state');
    const back = await visit(
      s,
      `/api/auth/callback?state=${state}&code=ada`,
      cookieFrom(open, 'flow'),
    );
    const code = new URL(back.headers.get('location')!).searchParams.get('code');
    const done = await visit(s, `${HANDOFF.finish}?code=${code}&verifier=${verifier}`);
    expect(cookieFrom(done, 'session')).toBeTruthy();
  } finally {
    await s.close();
  }
});
