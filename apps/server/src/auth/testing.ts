// Signs players in through the fake issuer in server tests.
import { type Actor, TERMS_VERSION } from 'zolvery/platform';
import type { App } from '../core/app';
import { forgetLookups } from '../core/shared';
import type { Param } from '../core/store';
import type { testServer } from '../core/testing';
import auth from '.';

export { auth };

type Server = Awaited<ReturnType<typeof testServer>>;

export const cookieFrom = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .find((c) => c.split('=')[0].endsWith(`zolvery_${name}`));

export function visit(s: Server, path: string, cookie = '') {
  return fetch(new URL(path, s.url), { redirect: 'manual', headers: { cookie } });
}

/**
 * Writes rows that the server remembers, such as players, sessions, and grants,
 * and makes it forget them.
 */
export async function rewrite(s: { app: App }, sql: string, ...params: Param[]) {
  const done = await s.app.store.run(sql, ...params);
  forgetLookups(s.app.store);
  return done;
}

/**
 * Signs in as `code` on a server that includes `auth`, accepting the terms and
 * choosing a name. With `terms: false` it does neither.
 * Pass the returned `headers` to `s.call(path, body, headers)`.
 */
export async function signIn(
  s: Server,
  code: string,
  o: { name?: string; maker?: boolean; moderator?: boolean; terms?: false } = {},
) {
  const start = await visit(s, '/api/auth/signin');
  const state = new URL(start.headers.get('location')!, s.url).searchParams.get('state')!;
  const done = await visit(
    s,
    `/api/auth/callback?${new URLSearchParams({ state, code })}`,
    cookieFrom(start, 'flow'),
  );
  const cookie = cookieFrom(done, 'session');
  if (!cookie) throw new Error(`Sign-in failed: ${done.headers.get('location')}`);
  const headers = { cookie };
  if (o.maker || o.moderator)
    await rewrite(
      s,
      'UPDATE players SET maker = ?, moderator = ? WHERE subject = ?',
      +!!o.maker,
      +!!o.moderator,
      `fake:${code}`,
    );
  if (o.terms !== false) {
    await s.call('/api/account/terms', { version: TERMS_VERSION }, headers);
    const named = await s.call('/api/account/name', { name: o.name ?? code }, headers);
    if (named.status !== 200) throw new Error(named.body.error);
  }
  const actor: Actor = (await s.call('/api/session', undefined, headers)).body.actor;
  return { actor, id: actor.id!, cookie, headers };
}

/** Signs in as `code` from a browser that holds `cookie`, such as a guest's. */
export async function signInFrom(s: Server, code: string, cookie: string, next = '/') {
  const start = await visit(s, `/api/auth/signin?${new URLSearchParams({ next })}`, cookie);
  const state = new URL(start.headers.get('location')!, s.url).searchParams.get('state')!;
  const done = await visit(
    s,
    `/api/auth/callback?${new URLSearchParams({ state, code })}`,
    `${cookieFrom(start, 'flow')}; ${cookie}`,
  );
  return { cookie: cookieFrom(done, 'session')!, to: done.headers.get('location') };
}
