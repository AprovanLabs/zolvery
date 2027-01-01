import { createPublicKey, type JsonWebKey, type KeyObject, verify } from 'node:crypto';
import { isSignInProvider, SIGN_IN_PROVIDERS, type SignInProvider } from 'zolvery/platform';
import type { Issuer, Release } from '../core/auth';
import { answer, caller, form, claimsOf as part, passing, Refused, removing } from './outside';

export const CALLBACK_PATH = '/api/auth/callback';
export const SIGN_IN_SCOPES = ['openid', 'email'];
/** Lets the server delete the player's own Cognito user. Asked for only when deleting. */
export const REMOVE_SCOPE = 'aws.cognito.signin.user.admin';

export interface CognitoConfig {
  poolId: string;
  clientId: string;
  /** Origin of the pool's managed login. */
  domain: string;
  /** A second client of the same pool that also offers outside providers. */
  socialId?: string;
}

const isClient = (id: string) => /^[0-9a-z]{10,128}$/.test(id);

/** Cognito's names for outside providers. */
export const PROVIDER_IDS: Record<SignInProvider, string> = {
  apple: 'SignInWithApple',
  google: 'Google',
};
const KNOWN = Object.keys(SIGN_IN_PROVIDERS) as SignInProvider[];
const providerOf = (name: unknown) =>
  KNOWN.find((p) => PROVIDER_IDS[p].toLowerCase() === String(name).toLowerCase());

/** Reads which outside providers are offered. None unless named. */
export function signInProviders(raw = ''): SignInProvider[] {
  const asked = raw
    .toLowerCase()
    .split(/[,\s]+/)
    .filter(Boolean);
  for (const p of asked)
    if (!isSignInProvider(p)) throw new Error(`SIGN_IN_PROVIDERS takes ${KNOWN.join(' and ')}`);
  return KNOWN.filter((p) => asked.includes(p));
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
  if (!isClient(clientId)) throw new Error('COGNITO_CLIENT_ID is malformed');
  const socialId = env.COGNITO_SOCIAL_CLIENT_ID?.trim();
  if (socialId && (!isClient(socialId) || socialId === clientId))
    throw new Error('COGNITO_SOCIAL_CLIENT_ID should be the id of a second client');
  const url = URL.parse(raw.includes('://') ? raw : `https://${raw}`);
  if (url?.protocol !== 'https:' || url.pathname !== '/' || url.search || url.username)
    throw new Error(
      'COGNITO_DOMAIN should look like https://name.auth.us-east-2.amazoncognito.com',
    );
  return { poolId, clientId, domain: url.origin, ...(socialId ? { socialId } : {}) };
}

/** What the linking trigger in `linking.cjs` says when it refuses a sign-in. */
export const REFUSALS = {
  unverified: 'This email address has not been verified',
  unlinked: 'This email already has an account that cannot be linked',
};

export class UnverifiedEmail extends Error {}

const SKEW_S = 60;
const KEYS_TTL = 6 * 3600_000;
const KEYS_RETRY = 60_000;

export function cognitoIssuer(
  { poolId, clientId, domain, socialId }: CognitoConfig,
  http: typeof fetch = fetch,
  o: { providers?: readonly SignInProvider[]; apple?: (subject: string) => Release } = {},
): Issuer {
  const providers = socialId ? (o.providers ?? []) : [];
  const usual = providers.length ? socialId! : clientId;
  const clientFor = (plain?: boolean) => (plain ? clientId : usual);
  const region = poolId.split('_')[0];
  const api = `https://cognito-idp.${region}.amazonaws.com`;
  // Cognito issues under either of two addresses, depending on the pool's issuer setting.
  const issuers = new Set([
    `${api}/${poolId}`,
    `https://issuer-cognito-idp.${region}.amazonaws.com/${poolId}`,
  ]);

  const call = caller(http);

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
        const body = await answer(res);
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

  async function claims(token: unknown, nonce: string | undefined, audience: string) {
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
    if (c.aud !== audience || c.token_use !== 'id') throw new Error('ID token is for another use');
    if (typeof c.exp !== 'number' || c.exp + SKEW_S < now) throw new Error('ID token expired');
    if (typeof c.iat !== 'number' || c.iat - SKEW_S > now) throw new Error('ID token is early');
    if (!nonce || c.nonce !== nonce) throw new Error('ID token nonce mismatch');
    if (typeof c.sub !== 'string' || !c.sub) throw new Error('ID token has no subject');
    return c;
  }

  /** Deletes the user the access token belongs to. */
  const deleteUser = (access: string) =>
    removing(async () => {
      const r = await call(`${api}/`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-amz-json-1.1',
          'x-amz-target': 'AWSCognitoIdentityProviderService.DeleteUser',
        },
        body: JSON.stringify({ AccessToken: access }),
      });
      if (r.ok) return;
      const e = await answer(r).catch(() => ({}));
      const type = String(e?.__type ?? '');
      if (type.includes('UserNotFoundException')) return;
      const message = `Cognito DeleteUser answered ${r.status} ${type}`;
      if (passing(r.status) || /TooManyRequests|InternalError|LimitExceeded|Throttl/.test(type))
        throw new Error(message);
      throw new Refused(message);
    });

  /** The Apple account behind a user, whether it began there or was linked later. */
  const appleId = (c: any): string | undefined => {
    const linked = Array.isArray(c.identities)
      ? c.identities.find((i: any) => providerOf(i?.providerName) === 'apple')?.userId
      : undefined;
    if (typeof linked === 'string' && linked) return linked;
    return /^signinwithapple_(.+)$/i.exec(String(c['cognito:username'] ?? ''))?.[1];
  };

  return {
    providers,
    authorizeUrl({ state, challenge, redirectUri, nonce, remove, provider, plain }) {
      const q = new URLSearchParams({
        response_type: 'code',
        client_id: clientFor(plain),
        redirect_uri: redirectUri,
        scope: [...SIGN_IN_SCOPES, ...(remove ? [REMOVE_SCOPE] : [])].join(' '),
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });
      if (nonce) q.set('nonce', nonce);
      if (provider) q.set('identity_provider', PROVIDER_IDS[provider]);
      if (remove) {
        q.set('prompt', 'login');
        if (remove.email) q.set('login_hint', remove.email);
      }
      return `${domain}/oauth2/authorize?${q}`;
    },

    explain(description) {
      // Cognito sometimes reports this right after the trigger links a sign-in.
      // The link holds, so going straight back to that provider succeeds.
      const clash = /already found an entry for username\s+([a-z]+)_/i.exec(description);
      const retry = clash && providerOf(clash[1]);
      if (retry) return providers.includes(retry) ? { retry } : { error: 'failed' };
      for (const [error, text] of Object.entries(REFUSALS))
        if (description.includes(text)) return { error };
      if (/PreSignUp failed with error/i.test(description)) return { error: 'failed' };
    },

    async exchange({ code, verifier, redirectUri, nonce, remove, plain }) {
      const client = clientFor(plain);
      const res = await call(
        `${domain}/oauth2/token`,
        form({
          grant_type: 'authorization_code',
          client_id: client,
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      );
      const tokens = await answer(res).catch(() => ({}));
      if (!res.ok) throw new Error(`Cognito token endpoint answered ${res.status} ${tokens.error}`);
      const c = await claims(tokens.id_token, nonce, client);
      if (typeof c.email !== 'string' || !c.email)
        throw new UnverifiedEmail('Email is not verified');
      if (c.email_verified !== true && c.email_verified !== 'true')
        throw new UnverifiedEmail('Email is not verified');
      const access = tokens.access_token;
      if (remove && typeof access !== 'string') throw new Error('No access token');
      const apple = remove && o.apple ? appleId(c) : undefined;
      return {
        subject: `${poolId}:${c.sub}`,
        email: c.email,
        name: '',
        remove: remove && typeof access === 'string' ? () => deleteUser(access) : undefined,
        ...(apple ? { release: o.apple!(apple) } : {}),
      };
    },

    signOutUrl: (returnTo) =>
      `${domain}/logout?${new URLSearchParams({ client_id: usual, logout_uri: returnTo })}`,
  };
}
