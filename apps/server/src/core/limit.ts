// Bounded limits on how often and how much one key may do.
import { isIPv6 } from 'node:net';
import { BUDGET } from './config';
import { HttpError } from './http';

export const tooMany = () => new HttpError(429, 'Slow down a little and try again');

/** A bounded fixed-window rate limit per key. Throws a 429 past `max`. */
export function limiter(max: number, windowMs: number, now = () => Date.now()) {
  // Every window has the same length, so insertion order is expiry order.
  const hits = new Map<string, { n: number; until: number }>();
  return (id: string) => {
    const t = now();
    let h = hits.get(id);
    if (!h || h.until <= t) {
      hits.delete(id);
      for (const [k, v] of hits) {
        if (v.until > t && hits.size < BUDGET.client.keys) break;
        hits.delete(k);
      }
      h = { n: 0, until: t + windowMs };
      hits.set(id, h);
    }
    if (++h.n > max) throw tooMany();
  };
}

/** Caps how many things one key holds at once. Returns the release, or null when full. */
export function gauge(max: number) {
  const held = new Map<string, number>();
  return (id: string): (() => void) | null => {
    const n = held.get(id) ?? 0;
    if (n >= max) return null;
    held.set(id, n + 1);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const left = held.get(id)! - 1;
      if (left) held.set(id, left);
      else held.delete(id);
    };
  };
}

/** The key limits count an address under. One IPv6 /64 is one client. */
export function clientKey(ip: string): string {
  if (!isIPv6(ip) || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const groups = tail === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill('0'), ...b];
  return `${groups.slice(0, 4).join(':')}::/64`;
}
