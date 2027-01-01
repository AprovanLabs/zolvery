// Bounded limits on how often and how much one key may do.
import { isIPv6 } from 'node:net';
import { BUDGET } from './config';
import { HttpError } from './http';

export const tooMany = () => new HttpError(429, 'Slow down a little and try again');
/** Refuses a daily match to someone without an account while too many play that way. */
export const crowded = () =>
  new HttpError(
    429,
    "Lots of people are playing today's games. Try again later or sign in.",
    'limit',
  );

/**
 * A bounded fixed-window rate limit per key. Throws a 429 past `max`, or calls
 * `past` instead, which may let the hit through.
 */
export function limiter(
  max: number,
  windowMs: number,
  now = () => Date.now(),
  past: () => void = () => {
    throw tooMany();
  },
) {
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
    if (++h.n > max) past();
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

/**
 * Lets work fill `share` of the time that passes. Idle time saves up to
 * `mostMs` of work. `left()` is what remains, from 0 to 1. `spend` takes the
 * time a piece of work that just ended took.
 */
export function allowance(share: number, mostMs: number, now = () => performance.now()) {
  let saved = mostMs;
  let at = now();
  const fill = () => {
    const t = now();
    saved = Math.min(mostMs, saved + (t - at) * share);
    at = t;
    return saved;
  };
  return {
    left: () => Math.max(0, fill()) / mostMs,
    spend(ms: number) {
      const t = now();
      const before = Math.min(mostMs, saved + Math.max(0, t - ms - at) * share);
      at = t;
      // One slow piece can't hold back the rest for long.
      saved = Math.max(-mostMs, Math.min(mostMs, before - ms * (1 - share)));
    },
  };
}

/** Runs work one piece at a time, in the order it was asked for. */
export function serial() {
  let turn: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const next = turn.then(work);
    turn = next.catch(() => {});
    return next;
  };
}

/**
 * Runs at most `max` pieces of work at once. Past `queue` more waiting, or
 * after waiting longer than `waitMs`, `full()` is thrown.
 */
export function slots(max: number, queue: number, full: () => Error, waitMs = Infinity) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    let late = false;
    if (active < max) active++;
    else if (waiting.length >= queue) throw full();
    else {
      const asked = performance.now();
      await new Promise<void>((go) => waiting.push(go));
      late = performance.now() - asked > waitMs;
    }
    try {
      if (late) throw full();
      return await work();
    } finally {
      const go = waiting.shift();
      if (go) go();
      else active--;
    }
  };
}
