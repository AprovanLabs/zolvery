import type { IncomingMessage } from 'node:http';
import type { Actor } from 'zolvery/platform';

export interface Identity {
  /** Stable id from the issuer. */
  subject: string;
  email: string;
  name: string;
}

/** An OpenID-style sign-in provider. Cognito implements this; development uses `fakeIssuer`. */
export interface Issuer {
  /** Where to send the browser to sign in. */
  authorizeUrl(o: { state: string; challenge: string; redirectUri: string }): string;
  /** Exchanges the returned code for an identity. */
  exchange(o: { code: string; verifier: string; redirectUri: string }): Promise<Identity>;
}

/** Maps a request to who sent it. The accounts feature provides the real one. */
export type Identify = (req: IncomingMessage) => Actor | Promise<Actor>;

/** Signs anyone in as the name given in the code. Development and tests only. */
export function fakeIssuer(): Issuer {
  return {
    authorizeUrl: ({ state, redirectUri }) =>
      `${redirectUri}?${new URLSearchParams({ state, code: 'dev' })}`,
    async exchange({ code }) {
      if (!/^[a-z0-9-]{1,30}$/.test(code)) throw new Error('Invalid code');
      return { subject: `fake:${code}`, email: `${code}@example.test`, name: code };
    },
  };
}
