import { createPublicKey, type JsonWebKey, type KeyObject, verify } from 'node:crypto';
import type { Issuer } from '../core/auth';
import { BUDGET } from '../core/config';
import { readCapped as capped } from '../core/http';

export const CALLBACK_PATH = '/api/auth/callback';
export const SIGN_IN_SCOPES = ['openid', 'email'];
/** Lets the server delete the player's own Cognito user. Asked for only when deleting. */
export const REMOVE_SCOPE = 'aws.cognito.signin.user.admin';

export interface CognitoConfig {
  poolId: string;
  clientId: string;
  /** Origin of the pool's managed login. */
  domain: string;
}

/** Reads the Cognito settings, or null when none are set. */
export function cognitoConfig(env: NodeJS.ProcessEnv): CognitoConfig | null {
  const poolId = env.COGNITO_POOL_ID?.trim() ?? '';
  const clientId = env.COGNITO_CLIENT_ID?.trim() ?? '';
  const raw = env.COGNITO_DOMAIN?.trim() ?? '';
  if (!poolId && !clientId && !raw) return null;
  if (!poolId || !clientId || !raw)
    throw new Error('Set all of COGNITO_POOL_ID, COGNITO_CLIENT_ID, and COGNITO_DOMAIN');
  if (!/^[a-z]{2}(-[a-z]+)+-\d_[0-9a-zA-Z]+$/.test(poolId))
    throw new Error('COGNITO_POOL_ID should look like us-east-2_AbC123');
  if (!/^[0-9a-z]{10,128}$/.test(clientId)) throw new Error('COGNITO_CLIENT_ID is malformed');
  const url = URL.parse(raw.includes('://') ? raw : `https://${raw}`);
  if (url?.protocol !== 'https:' || url.pathname !== '/' || url.search || url.username)
    throw new Error(
      'COGNITO_DOMAIN should look like https://name.auth.us-east-2.amazoncognito.com',
    );
  return { poolId, clientId, domain: url.origin };
}

/** What the linking trigger in `linking.cjs` says when it refuses a Google sign-in. */
export const REFUSALS = {
  unverified: 'Google has not verified this email address',
  unlinked: 'This email already has an account that cannot be linked to Google',
};

export class UnverifiedEmail extends Error {}
class Refused extends Error {}

const SKEW_S = 60;
const KEYS_TTL = 6 * 3600_000;
const KEYS_RETRY = 60_000;

async function readCapped(res: Response): Promise<any> {
  const text = await capped(res, BUDGET.auth.responseBytes);
  return text ? JSON.parse(text) : {};
}
const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString());

export function cognitoIssuer(
  { poolId, clientId, domain }: CognitoConfig,
  http: typeof fetch = fetch,
): Issuer {
  const region = poolId.split('_')[0];
  const api = `https://cognito-idp.${region}.amazonaws.com`;
  // Cognito issues under either of two addresses, depending on the pool's issuer setting.
  const issuers = new Set([
    `${api}/${poolId}`,
    `https://issuer-cognito-idp.${region}.amazonaws.com/${poolId}`,
  ]);

  const call = (url: string, init: RequestInit = {}) =>
    http(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(BUDGET.auth.exchangeMs) });

  // At most one key set per issuer address.
  const keySets = new Map<
    string,
    { keys: Map<string, KeyObject>; at: number; loading?: Promise<void> }
  >();

  async function key(iss: string, kid: string): Promise<KeyObject> {
    let set = keySets.get(iss);
    if (!set) {
      set = { keys: new Map(), at: 0 };
      keySets.set(iss, set);
    }
    const s = set;
    const age = Date.now() - s.at;
    if (!s.loading && (age > KEYS_TTL || (!s.keys.has(kid) && age > KEYS_RETRY))) {
      s.loading = (async () => {
        const res = await call(`${iss}/.well-known/jwks.json`);
        if (!res.ok) throw new Error(`Cognito keys answered ${res.status}`);
        const body = await readCapped(res);
        const keys = new Map<string, KeyObject>();
        for (const k of (body.keys ?? []).slice(0, 10) as (JsonWebKey & { kid?: string })[]) {
          if (k.kty === 'RSA' && k.kid && (!k.alg || k.alg === 'RS256'))
            keys.set(k.kid, createPublicKey({ key: k, format: 'jwk' }));
        }
        s.keys = keys;
        s.at = Date.now();
      })().finally(() => {
        s.loading = undefined;
      });
    }
    await s.loading;
    const found = s.keys.get(kid);
    if (!found) throw new Error('Unknown Cognito signing key');
    return found;
  }

  async function claims(token: unknown, nonce: string | undefined) {
    if (typeof token !== 'string') throw new Error('No ID token');
    const [h, p, sig, extra] = token.split('.');
    if (!h || !p || !sig || extra !== undefined) throw new Error('Malformed ID token');
    const header = part(h);
    const c = part(p);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string')
      throw new Error('Unexpected ID token algorithm');
    if (!issuers.has(c.iss)) throw new Error('ID token is from another issuer');
    const k = await key(c.iss, header.kid);
    if (!verify('RSA-SHA256', Buffer.from(`${h}.${p}`), k, Buffer.from(sig, 'base64url')))
      throw new Error('Bad ID token signature');
    const now = Date.now() / 1000;
    if (c.aud !== clientId || c.token_use !== 'id') throw new Error('ID token is for another use');
    if (typeof c.exp !== 'number' || c.exp + SKEW_S < now) throw new Error('ID token expired');
    if (typeof c.iat !== 'number' || c.iat - SKEW_S > now) throw new Error('ID token is early');
    if (!nonce || c.nonce !== nonce) throw new Error('ID token nonce mismatch');
    if (typeof c.sub !== 'string' || !c.sub) throw new Error('ID token has no subject');
    return c;
  }

  /** Deletes the user the access token belongs to, trying again after passing failures. */
  async function deleteUser(access: string) {
    const { removeTries, removePauseMs, removeMs } = BUDGET.auth;
    const began = Date.now();
    for (let tries = 1; ; tries++) {
      let failure: Error;
      try {
        const r = await call(`${api}/`, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-amz-json-1.1',
            'x-amz-target': 'AWSCognitoIdentityProviderService.DeleteUser',
          },
          body: JSON.stringify({ AccessToken: access }),
        });
        if (r.ok) return;
        const e = await readCapped(r).catch(() => ({}));
        const type = String(e?.__type ?? '');
        if (type.includes('UserNotFoundException')) return;
        failure = new Error(`Cognito DeleteUser answered ${r.status} ${type}`);
        const passing =
          r.status >= 500 ||
          r.status === 429 ||
          /TooManyRequests|InternalError|LimitExceeded|Throttl/.test(type);
        if (!passing) throw new Refused(failure.message);
      } catch (e) {
        if (e instanceof Refused) throw e;
        failure = e as Error;
      }
      const pause = removePauseMs * tries;
      if (tries >= removeTries || Date.now() - began + pause > removeMs) throw failure;
      await new Promise((ok) => setTimeout(ok, pause));
    }
  }

  return {
    authorizeUrl({ state, challenge, redirectUri, nonce, remove, provider }) {
      const q = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: [...SIGN_IN_SCOPES, ...(remove ? [REMOVE_SCOPE] : [])].join(' '),
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });
      if (nonce) q.set('nonce', nonce);
      if (provider) q.set('identity_provider', provider);
      if (remove) {
        q.set('prompt', 'login');
        if (remove.email) q.set('login_hint', remove.email);
      }
      return `${domain}/oauth2/authorize?${q}`;
    },

    explain(description) {
      // Cognito sometimes reports this right after the trigger links a Google sign-in.
      // The link holds, so going straight back to Google succeeds.
      if (/already found an entry for username/i.test(description)) return { retry: 'Google' };
      for (const [error, text] of Object.entries(REFUSALS))
        if (description.includes(text)) return { error };
      if (/PreSignUp failed with error/i.test(description)) return { error: 'failed' };
    },

    async exchange({ code, verifier, redirectUri, nonce, remove }) {
      const res = await call(`${domain}/oauth2/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }).toString(),
      });
      const tokens = await readCapped(res).catch(() => ({}));
      if (!res.ok) throw new Error(`Cognito token endpoint answered ${res.status} ${tokens.error}`);
      const c = await claims(tokens.id_token, nonce);
      if (typeof c.email !== 'string' || !c.email)
        throw new UnverifiedEmail('Email is not verified');
      if (c.email_verified !== true && c.email_verified !== 'true')
        throw new UnverifiedEmail('Email is not verified');
      const access = tokens.access_token;
      if (remove && typeof access !== 'string') throw new Error('No access token');
      return {
        subject: `${poolId}:${c.sub}`,
        email: c.email,
        name: '',
        remove: remove && typeof access === 'string' ? () => deleteUser(access) : undefined,
      };
    },

    signOutUrl: (returnTo) =>
      `${domain}/logout?${new URLSearchParams({ client_id: clientId, logout_uri: returnTo })}`,
  };
}
