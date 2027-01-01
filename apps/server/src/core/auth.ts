import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Actor, SignInProvider } from 'zolvery/platform';

export interface Identity {
  /** Stable id from the issuer. */
  subject: string;
  /** A verified email address. */
  email: string;
  /** A suggested display name, or empty. */
  name: string;
  /** Removes this identity at the issuer. Present only when the exchange asked for it. */
  remove?: () => Promise<void>;
  /** A further trip that removing this identity takes first where it can. Present only beside `remove`. */
  release?: Release;
}

/** A trip to an outside provider for leave to end its connection to an identity. */
export interface Release {
  /** Where the owner ends the connection themselves when this trip can't be made. */
  provider: SignInProvider;
  authorizeUrl(o: { state: string; redirectUri: string; nonce: string }): string;
  /** Exchanges the returned code. Resolves to what ends the connection, or null for another account. */
  exchange(o: {
    code: string;
    redirectUri: string;
    nonce: string;
  }): Promise<(() => Promise<void>) | null>;
}

/** An OpenID-style sign-in provider. Cognito implements this; development uses `fakeIssuer`. */
export interface Issuer {
  /** Outside providers this issuer offers. */
  providers?: readonly SignInProvider[];
  /**
   * Where to send the browser to sign in. `remove` asks for a fresh sign-in that may delete.
   * `provider` goes straight to one provider, and `plain` offers none of them.
   */
  authorizeUrl(o: {
    state: string;
    challenge: string;
    redirectUri: string;
    nonce?: string;
    remove?: { email: string };
    provider?: SignInProvider;
    plain?: boolean;
  }): string;
  /**
   * Explains an error the issuer sent back: `retry` names a provider to try once more with,
   * and `error` is a code for the sign-in page.
   */
  explain?(description: string): { retry: SignInProvider } | { error: string } | undefined;
  /** Exchanges the returned code for an identity. */
  exchange(o: {
    code: string;
    verifier: string;
    redirectUri: string;
    nonce?: string;
    remove?: boolean;
    plain?: boolean;
  }): Promise<Identity>;
  /**
   * Removes an identity without its owner present. Resolves also when it is already gone.
   * Leaves any connection at an outside provider, which only a `release` can end.
   */
  forget?(subject: string): Promise<void>;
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

const ACCOUNT = Symbol('account');

/** The actor for an API token of `account`, limited to `scope` and never a moderator. */
export function tokenActor(account: Actor, scope: NonNullable<Actor['scope']>): Actor {
  const actor = { ...account, moderator: false, scope, [ACCOUNT]: account };
  return actor;
}

/** The account behind an actor, with the roles a token leaves out. */
export const accountOf = (actor: Actor): Actor =>
  (actor as Actor & { [ACCOUNT]?: Actor })[ACCOUNT] ?? actor;
