import { type Action, type Actor, can, type GameDetail } from 'zolvery/platform';
import { type App, PLAYERS } from '../core/app';
import { HttpError, requireCan } from '../core/http';

/** Loads a game the actor may act on. */
export async function gameFor(
  app: App,
  actor: Actor,
  slug: unknown,
  action: Action = 'game.view',
): Promise<GameDetail> {
  const game = typeof slug === 'string' ? await app.catalog.get(slug) : null;
  if (!game || !can(actor, 'game.view', game)) throw new HttpError(404, 'Not found');
  requireCan(actor, action, game);
  return game;
}

/** Resolves current display names. */
export function namer(app: App, ids: readonly string[]) {
  const known = app.services.get(PLAYERS).names([...new Set(ids)]);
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

/** A bounded fixed-window rate limit per key. */
export function limiter(max: number, windowMs: number, now = () => Date.now()) {
  const hits = new Map<string, { n: number; until: number }>();
  return (id: string) => {
    const t = now();
    let h = hits.get(id);
    if (!h || h.until <= t) {
      if (hits.size >= 5000) {
        for (const [k, v] of hits) if (v.until <= t) hits.delete(k);
        if (hits.size >= 5000) hits.delete(hits.keys().next().value!);
      }
      h = { n: 0, until: t + windowMs };
      hits.set(id, h);
    }
    if (++h.n > max) throw new HttpError(429, 'Slow down a little and try again');
  };
}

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
