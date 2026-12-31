import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Actor } from 'zolvery/platform';

export interface Identity {
  /** Stable id from the issuer. */
  subject: string;
  /** A verified email address. */
  email: string;
  /** A suggested display name, or empty. */
  name: string;
  /** Removes this identity at the issuer. Present only when the exchange asked for it. */
  remove?: () => Promise<void>;
}

/** An OpenID-style sign-in provider. Cognito implements this; development uses `fakeIssuer`. */
export interface Issuer {
  /**
   * Where to send the browser to sign in. `remove` asks for a fresh sign-in that may delete.
   * `provider` skips the issuer's own page for one of its providers.
   */
  authorizeUrl(o: {
    state: string;
    challenge: string;
    redirectUri: string;
    nonce?: string;
    remove?: { email: string };
    provider?: string;
  }): string;
  /**
   * Explains an error the issuer sent back: `retry` names a provider to try once more with,
   * and `error` is a code for the sign-in page.
   */
  explain?(description: string): { retry: string } | { error: string } | undefined;
  /** Exchanges the returned code for an identity. */
  exchange(o: {
    code: string;
    verifier: string;
    redirectUri: string;
    nonce?: string;
    remove?: boolean;
  }): Promise<Identity>;
  /** Where to send the browser to end the issuer's own session. */
  signOutUrl?(returnTo: string): string;
}

/**
 * Maps a request to who sent it. The accounts feature provides the real one.
 * Given `res`, it may renew the caller's cookie there.
 */
export type Identify = (req: IncomingMessage, res?: ServerResponse) => Actor | Promise<Actor>;

export const FAKE_PREFIX = 'fake:';

/**
 * Signs anyone in as the name given in the code. Development and tests only.
 * With `chooser`, the browser picks the name on that page.
 */
export function fakeIssuer(chooser?: string): Issuer {
  return {
    authorizeUrl({ state, redirectUri, remove }) {
      if (remove?.email)
        return `${redirectUri}?${new URLSearchParams({ state, code: remove.email.split('@')[0] })}`;
      if (chooser) return `${chooser}?${new URLSearchParams({ state })}`;
      return `${redirectUri}?${new URLSearchParams({ state, code: 'dev' })}`;
    },
    async exchange({ code }) {
      if (!/^[a-z0-9-]{1,30}$/.test(code)) throw new Error('Invalid code');
      return { subject: FAKE_PREFIX + code, email: `${code}@example.test`, name: code };
    },
  };
}
