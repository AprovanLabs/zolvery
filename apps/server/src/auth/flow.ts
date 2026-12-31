import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isLoopback } from '../core/config';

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

/** One trip to the issuer and back. */
export interface Flow {
  state: string;
  verifier: string;
  nonce: string;
  next: string;
  /** The player deleting their account, when that is the purpose. */
  remove?: string;
  /** Finishes removing an identity whose account is already deleted. */
  finish?: true;
  /** The guest who started this sign-in. */
  guest?: string;
  /** This flow repeats one that the issuer said to try again. */
  retried?: true;
}

export const FLOW_MS = 15 * 60_000;

/** Seals flows into cookies, so starting a sign-in costs the server no storage. */
export function flowSealer() {
  const key = randomBytes(32);
  const mac = (s: string) => createHmac('sha256', key).update(s).digest('base64url');
  return {
    seal(f: Flow) {
      const body = Buffer.from(JSON.stringify({ ...f, until: Date.now() + FLOW_MS })).toString(
        'base64url',
      );
      return `${body}.${mac(body)}`;
    },
    open(sealed: string | undefined): Flow | null {
      const [body, sig] = (sealed ?? '').split('.');
      if (!body || !sig || !same(sig, mac(body))) return null;
      const f = JSON.parse(Buffer.from(body, 'base64url').toString());
      return f.until > Date.now() ? f : null;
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
