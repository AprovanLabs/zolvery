// Ends a player's Sign in with Apple connection when their account is deleted.
// Cognito keeps Apple's tokens, so the server asks Apple for one of its own.
import type { KeyObject } from 'node:crypto';
import type { Release } from '../core/auth';
import { appleKey, appleTeam, es256 } from '../core/jwt';
import { answer, caller, claimsOf, form, passing, Refused, removing } from './outside';

export const APPLE = 'https://appleid.apple.com';
const SECRET_S = 300;

export interface AppleConfig {
  /** The Services ID. */
  client: string;
  team: string;
  keyId: string;
  key: KeyObject;
}

/** Reads the Sign in with Apple settings, or null when none are set. */
export function appleConfig(env: NodeJS.ProcessEnv): AppleConfig | null {
  const client = env.APPLE_SIGNIN_CLIENT_ID?.trim() ?? '';
  const keyId = env.APPLE_SIGNIN_KEY_ID?.trim() ?? '';
  const raw = env.APPLE_SIGNIN_PRIVATE_KEY?.trim() ?? '';
  if (!client && !keyId && !raw) return null;
  if (!client || !keyId || !raw)
    throw new Error(
      'Set all of APPLE_SIGNIN_CLIENT_ID, APPLE_SIGNIN_KEY_ID, and APPLE_SIGNIN_PRIVATE_KEY',
    );
  const team = appleTeam(env.APPLE_TEAM_ID);
  if (!team) throw new Error('Sign in with Apple needs APPLE_TEAM_ID');
  if (!/^[A-Za-z0-9.-]{3,155}$/.test(client))
    throw new Error('APPLE_SIGNIN_CLIENT_ID is the Services ID, such as com.example.signin');
  if (!/^[A-Z0-9]{10}$/.test(keyId))
    throw new Error('APPLE_SIGNIN_KEY_ID is the ten-character key id');
  return { client, team, keyId, key: appleKey(raw, 'APPLE_SIGNIN_PRIVATE_KEY') };
}

/** Returns the release for one Apple account, named by its `sub`. */
export function appleRelease(
  { client, team, keyId, key }: AppleConfig,
  http: typeof fetch = fetch,
): (subject: string) => Release {
  const call = caller(http);
  const post = (path: string, fields: Record<string, string>) => {
    const iat = Math.floor(Date.now() / 1000);
    const secret = es256(
      { alg: 'ES256', kid: keyId },
      { iss: team, iat, exp: iat + SECRET_S, aud: APPLE, sub: client },
      key,
    );
    return call(`${APPLE}${path}`, form({ client_id: client, client_secret: secret, ...fields }));
  };
  const failure = async (what: string, res: Response) => {
    const e = await answer(res).catch(() => ({}));
    const code = /^[a-z_]{1,40}$/.test(e?.error) ? ` ${e.error}` : '';
    return new (passing(res.status) ? Error : Refused)(
      `Apple ${what} answered ${res.status}${code}`,
    );
  };

  return (subject) => ({
    provider: 'apple',
    // Without a scope Apple answers in the query, so the usual callback serves.
    authorizeUrl: ({ state, redirectUri, nonce }) =>
      `${APPLE}/auth/authorize?${new URLSearchParams({
        client_id: client,
        redirect_uri: redirectUri,
        response_type: 'code',
        response_mode: 'query',
        state,
        nonce,
      })}`,

    async exchange({ code, redirectUri, nonce }) {
      const res = await post('/auth/token', {
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });
      if (!res.ok) throw await failure('token endpoint', res);
      const t = await answer(res);
      // Read straight from Apple over TLS, which vouches for it (OpenID Connect Core 3.1.3.7).
      const c = claimsOf(String(t.id_token ?? '').split('.')[1] ?? '');
      if (c.iss !== APPLE || c.aud !== client) throw new Error('Apple ID token is for another use');
      if (typeof c.exp !== 'number' || c.exp < Date.now() / 1000)
        throw new Error('Apple ID token expired');
      // Apple lets the nonce go only where it says nonces aren't supported.
      const waived = c.nonce === undefined && c.nonce_supported === false;
      if (c.nonce !== nonce && !waived) throw new Error('Apple ID token nonce mismatch');
      if (typeof c.sub !== 'string' || !c.sub) throw new Error('Apple ID token has no subject');
      // Cognito may lowercase the id in a username.
      if (c.sub.toLowerCase() !== subject.toLowerCase()) return null;
      const hint = typeof t.refresh_token === 'string' ? 'refresh_token' : 'access_token';
      const token = t[hint];
      if (typeof token !== 'string' || !token) throw new Error('Apple gave no token');
      return () =>
        removing(async () => {
          const r = await post('/auth/revoke', { token, token_type_hint: hint });
          if (!r.ok) throw await failure('revocation', r);
        });
    },
  });
}
