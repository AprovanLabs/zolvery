import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { BUDGET, isLoopback } from '../core/config';
import { cache } from '../core/shared';

export function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const pair of (req.headers.cookie ?? '').split(';')) {
    const at = pair.indexOf('=');
    if (at > 0 && pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return undefined;
}

export function cookies(secure: boolean) {
  const name = (n: string) => (secure ? `__Host-zolvery_${n}` : `zolvery_${n}`);
  return {
    get: (req: IncomingMessage, n: string) => readCookie(req, name(n)),
    /** An empty value clears the cookie. */
    set(res: ServerResponse, n: string, value: string, ms = 0) {
      const age = value ? Math.floor(ms / 1000) : 0;
      res.appendHeader(
        'set-cookie',
        `${name(n)}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
      );
    },
  };
}

export const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** What a trip to the issuer is for. */
export interface Purpose {
  next: string;
  /** The player deleting their account, when that is the purpose. */
  remove?: string;
  /** Finishes removing an identity whose account is already deleted. */
  finish?: true;
  /** Deletes the suspended account of whoever signs in. */
  leave?: true;
  /** The guest who started this sign-in. */
  guest?: string;
}

/** A trip in the system's browser sheet on behalf of a phone app. */
export interface Handoff {
  /** PKCE challenge from the app. */
  challenge: string;
  /** Hash of the session the app's web view held at the start. */
  from: string;
}

/** One trip to the issuer and back. */
export interface Flow extends Purpose {
  state: string;
  verifier: string;
  nonce: string;
  /** This flow repeats one that the issuer said to try again. */
  retried?: true;
  /** Stays with the issuer: offers no outside providers and visits none. */
  plain?: true;
  handoff?: Handoff;
  /** Key of the identity waiting for this second trip to an outside provider. */
  held?: string;
}

export const FLOW_MS = 15 * 60_000;
/** How long a finished sign-in waits for the phone app to collect it. */
export const HANDOFF_MS = 2 * 60_000;

/** Seals values into cookies and links, so starting a sign-in costs the server no storage. */
export function sealer<T extends object>(ms = FLOW_MS) {
  const key = randomBytes(32);
  const mac = (s: string) => createHmac('sha256', key).update(s).digest('base64url');
  return {
    seal(f: T) {
      const body = Buffer.from(JSON.stringify({ ...f, until: Date.now() + ms })).toString(
        'base64url',
      );
      return `${body}.${mac(body)}`;
    },
    open(sealed: string | null | undefined): T | null {
      const [body, sig] = (sealed ?? '').split('.');
      if (!body || !sig || !same(sig, mac(body))) return null;
      const f = JSON.parse(Buffer.from(body, 'base64url').toString());
      return f.until > Date.now() ? f : null;
    },
  };
}

/** Holds values in memory for a while, each to be taken once. */
export function holding<T>(ms: number) {
  const held = cache<string, { value: T; until: number }>(BUDGET.auth.held);
  return {
    put(value: T) {
      const key = randomBytes(32).toString('base64url');
      held.set(key, { value, until: Date.now() + ms });
      return key;
    },
    take(key: string | null | undefined): T | undefined {
      const h = key ? held.get(key) : undefined;
      if (!h) return undefined;
      held.delete(key!);
      return h.until > Date.now() ? h.value : undefined;
    },
  };
}

const PROXY_HEADERS = ['forwarded', 'via', 'x-real-ip', 'x-forwarded-for', 'x-forwarded-host'];

/** True for a request made directly from this machine to a loopback address. */
export function isLocal(req: IncomingMessage): boolean {
  if (PROXY_HEADERS.some((h) => req.headers[h] !== undefined)) return false;
  if (req.headers['x-forwarded-proto'] !== undefined) return false;
  const peer = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  if (peer !== '127.0.0.1' && peer !== '::1') return false;
  const host = URL.parse(`http://${req.headers.host ?? ''}`);
  return !!host && isLoopback(host.hostname);
}
