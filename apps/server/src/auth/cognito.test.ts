import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { testServer } from '../core/testing';
import { cognitoConfig, cognitoIssuer, UnverifiedEmail } from './cognito';
import { hash } from './players';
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
  };
  const http = (async (url: string, init: RequestInit = {}) => {
    state.calls.push({ url, body: String(init.body ?? ''), headers: init.headers });
    if (url.endsWith('/jwks.json')) return Response.json({ keys: [jwk] });
    if (url.endsWith('/oauth2/token'))
      return Response.json({ id_token: state.token, access_token: 'access' });
    return Response.json({}, { status: state.deleteStatus });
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
  } finally {
    await s.close();
  }
});
