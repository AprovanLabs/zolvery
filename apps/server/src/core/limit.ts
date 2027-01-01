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

/** Further bounds on `slots()`. */
export interface SlotOptions {
  /** Of `max`, how many slots only urgent work may take. */
  reserve?: number;
  /** Caps how much waits across every set of slots that shares it. */
  shared?: { waiting: number; max: number };
  /**
   * Least share of the time that other work keeps while urgent work waits.
   * `mostMs` bounds how far ahead or behind that share it may get.
   */
  share?: { least: number; mostMs: number };
}

/** How one piece of work asks for a slot. */
export interface Turn {
  /** May take reserved slots, goes ahead of other waiting work, and displaces it from a full queue. */
  urgent?: boolean;
  /** Replaces the `waitMs` of these slots. */
  waitMs?: number;
  /** Called when the work has to wait. `leave` gives up its place. Returns what to undo after. */
  onWait?: (leave: () => void) => () => void;
}

interface Waiter {
  urgent: boolean;
  go(): void;
  drop(): void;
}

/**
 * Runs at most `max` pieces of work at once. Past `queue` more waiting, or
 * after waiting longer than `waitMs`, `full()` is thrown.
 */
export function slots(
  max: number,
  queue: number,
  full: () => Error,
  waitMs = Infinity,
  { reserve = 0, shared, share }: SlotOptions = {},
) {
  let active = 0;
  // Time other work is owed under `share`. Counting time keeps the share the
  // same whether urgent work comes as many short pieces or a few long ones.
  let owed = 0;
  const count = (urgent: boolean, ms: number) => {
    if (!share) return;
    if (!urgent) owed = Math.max(-share.mostMs, owed - ms);
    else {
      // Only time spent while other work waits earns it more than an even start.
      const most = waiting.some((w) => !w.urgent) ? share.mostMs : Math.max(0, owed);
      owed = Math.min(most, owed + (ms * share.least) / (1 - share.least));
    }
  };
  const next = () =>
    (share && owed > 0 && waiting.find((w) => !w.urgent && fits(false))) || waiting[0];
  // Urgent work waits ahead of the rest.
  const waiting: Waiter[] = [];
  const fits = (urgent: boolean) => active < (urgent ? max : max - reserve);
  const crowded = () => waiting.length >= queue || (!!shared && shared.waiting >= shared.max);

  return async <T>(
    work: () => Promise<T>,
    { urgent = false, waitMs: most = waitMs, onWait }: Turn = {},
  ): Promise<T> => {
    if (fits(urgent)) active++;
    else {
      if (crowded()) {
        const last = waiting.at(-1);
        if (!urgent || !last || last.urgent) throw full();
        last.drop();
      }
      await new Promise<void>((resolve, reject) => {
        const leave = () => {
          waiting.splice(waiting.indexOf(w), 1);
          if (shared) shared.waiting--;
          clearTimeout(timer);
          undo?.();
        };
        const w: Waiter = {
          urgent,
          go() {
            // A busy event loop can run the timer late.
            if (timer && performance.now() - asked > most) return w.drop();
            leave();
            active++;
            resolve();
          },
          drop() {
            leave();
            reject(full());
          },
        };
        const asked = performance.now();
        const timer = Number.isFinite(most) ? setTimeout(w.drop, most).unref() : undefined;
        const after = urgent ? waiting.findIndex((x) => !x.urgent) : -1;
        waiting.splice(after < 0 ? waiting.length : after, 0, w);
        if (shared) shared.waiting++;
        const undo = onWait?.(w.drop);
      });
    }
    const began = share ? performance.now() : 0;
    try {
      return await work();
    } finally {
      active--;
      if (share) count(urgent, performance.now() - began);
      while (waiting.length && fits(waiting[0].urgent)) next().go();
    }
  };
}

/** `slots()` for each key, with at most `all` pieces waiting across every key. */
export function slotsPerKey(
  max: number,
  queue: number,
  all: number,
  full: () => Error,
  waitMs = Infinity,
  { reserve }: Pick<SlotOptions, 'reserve'> = {},
) {
  const shared = { waiting: 0, max: all };
  const keys = new Map<string, { run: ReturnType<typeof slots>; users: number }>();
  return async <T>(id: string, work: () => Promise<T>, turn?: Turn): Promise<T> => {
    let k = keys.get(id);
    if (!k) {
      k = { run: slots(max, queue, full, waitMs, { reserve, shared }), users: 0 };
      keys.set(id, k);
    }
    k.users++;
    try {
      return await k.run(work, turn);
    } finally {
      if (!--k.users) keys.delete(id);
    }
  };
}
