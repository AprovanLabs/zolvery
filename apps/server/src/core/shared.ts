import {
  type Action,
  type Actor,
  APP_PARAM,
  can,
  countsGame,
  type GameDetail,
  type GameSummary,
  inApp,
  isAppPlatform,
} from 'zolvery/platform';
import { type App, billing, PLAYERS, seenBy } from './app';
import { BUDGET } from './config';
import { inTransaction } from './db/store';
import { HttpError, requireCan } from './http';
import type { Store } from './store';

/** Loads a game the actor may act on. */
export async function gameFor(
  app: App,
  actor: Actor,
  slug: unknown,
  action: Action = 'game.view',
): Promise<GameDetail> {
  const found = typeof slug === 'string' ? await app.catalog.get(slug) : null;
  const game = found && (await seenBy(app, actor, found));
  if (!game || !can(actor, 'game.view', game)) throw new HttpError(404, 'Not found');
  requireCan(actor, action, game);
  return game;
}

/** Whether a request's `app` offers a game. Without one, every game is offered. */
export function offered(url: URL): (g: GameSummary) => boolean {
  const app = url.searchParams.get(APP_PARAM);
  if (app === null) return () => true;
  if (!isAppPlatform(app)) throw new HttpError(400, 'Unknown app');
  return inApp;
}

/** Resolves current display names. */
export async function namer(app: App, ids: readonly string[]) {
  const known = await app.services.get(PLAYERS).names([...new Set(ids)]);
  return (id: string) => known.get(id) ?? 'Former player';
}

export function body<T>(value: unknown): Partial<T> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new HttpError(400, 'Expected an object');
  return value as Partial<T>;
}

export const intParam = (v: string | null, fallback: number, max: number) => {
  const n = Number(v ?? fallback);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback;
};

/** Runs work for the same key one at a time, in order. */
export function serializer() {
  const locks = new Map<string, Promise<unknown>>();
  return <T>(k: string, work: () => Promise<T>): Promise<T> => {
    const run = (locks.get(k) ?? Promise.resolve()).then(work);
    const tail = run.catch(() => undefined);
    locks.set(k, tail);
    void tail.then(() => locks.get(k) === tail && locks.delete(k));
    return run;
  };
}

/**
 * Starts a match the player chose, within their daily allowances. Today's daily match
 * counts only toward the different games played, and only when the plans say so.
 */
export function withinAllowance<T>(
  app: App,
  actor: Actor,
  game: { slug: string; private?: true },
  work: () => Promise<T>,
  daily = false,
): Promise<T> {
  const b = billing(app);
  const run = daily
    ? work
    : () =>
        b.spend(
          actor,
          'serverMatches',
          work,
          "You've started as many games as you can today. Come back tomorrow.",
        );
  return countsGame(actor, game, daily) ? b.count(actor, game.slug, run) : run();
}

/**
 * A list of listeners. `tell` calls each in turn and waits for it. Failures are
 * logged, unless `strict`, when the first one stops the rest and is thrown. With
 * `after`, a call inside a transaction of that store waits for its commit.
 */
export function listeners<A extends unknown[]>(o: { strict?: boolean; after?: Store } = {}) {
  const fns = new Set<(...args: A) => unknown>();
  const now = async (args: A) => {
    for (const fn of [...fns]) {
      if (o.strict) await fn(...args);
      else
        try {
          await fn(...args);
        } catch (e) {
          console.error(e);
        }
    }
  };
  return {
    add(fn: (...args: A) => unknown): () => void {
      fns.add(fn);
      return () => void fns.delete(fn);
    },
    get size() {
      return fns.size;
    },
    async tell(...args: A): Promise<void> {
      if (!fns.size) return;
      if (o.after && inTransaction(o.after)) o.after.afterCommit(() => now(args));
      else await now(args);
    },
  };
}

/** Remembers the `max` values used last, and with `weight` only those weighing `most` together. */
export function cache<K, V>(max: number, weight?: { of(v: V): number; most: number }) {
  const map = new Map<K, V>();
  const sizes = new Map<K, number>();
  let held = 0;
  const drop = (k: K) => {
    map.delete(k);
    if (!weight) return;
    held -= sizes.get(k) ?? 0;
    sizes.delete(k);
  };
  return {
    get(k: K): V | undefined {
      if (!map.has(k)) return undefined;
      const v = map.get(k)!;
      map.delete(k);
      map.set(k, v);
      return v;
    },
    has: (k: K) => map.has(k),
    set(k: K, v: V) {
      drop(k);
      map.set(k, v);
      if (weight) {
        const n = weight.of(v);
        sizes.set(k, n);
        held += n;
      }
      while (map.size > max || (weight && held > weight.most)) drop(map.keys().next().value!);
    },
    delete: drop,
    clear: () => {
      map.clear();
      sizes.clear();
      held = 0;
    },
    get size() {
      return map.size;
    },
  };
}

const forgetting = new WeakMap<Store, (() => void)[]>();

/**
 * Remembers at most `max` values read from `store`. Call `drop(key)` in the
 * transaction that changes what `key` holds. Reads inside a transaction go to the
 * store. `undefined` isn't remembered.
 */
export function lookups<V>(store: Store, max: number) {
  const kept = cache<string, V>(max);
  // Keys being changed stay out of memory until their commit. A commit whose outcome
  // is unknown never reports back, so a hold ends by itself after a while.
  const held = cache<string, number>(max);
  const holdMs = 2 * BUDGET.db.queryMs;
  let allHeld = 0;
  let epoch = 0;
  const isHeld = (k: string) => {
    if (!held.size && !allHeld) return false;
    const now = Date.now();
    return allHeld > now || (held.get(k) ?? 0) > now;
  };
  const forget = (k: string) => {
    epoch++;
    kept.delete(k);
  };
  const clear = () => {
    epoch++;
    kept.clear();
  };
  forgetting.set(store, [...(forgetting.get(store) ?? []), clear]);
  return {
    async get(k: string, load: () => Promise<V | undefined>): Promise<V | undefined> {
      if (inTransaction(store)) return load();
      if (kept.has(k)) return kept.get(k);
      const before = epoch;
      const v = await load();
      if (v !== undefined && epoch === before && !isHeld(k)) kept.set(k, v);
      return v;
    },
    drop(k: string) {
      forget(k);
      if (!inTransaction(store)) return;
      const until = Date.now() + holdMs;
      if (held.size >= max && !held.has(k)) allHeld = until;
      held.set(k, until);
      store.afterCommit(() => {
        held.delete(k);
        forget(k);
      });
    },
  };
}

/** Empties every `lookups()` over `store`, for tests that write rows directly. */
export function forgetLookups(store: Store) {
  for (const clear of forgetting.get(store) ?? []) clear();
}
