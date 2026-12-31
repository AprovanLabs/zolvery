import { type Action, type Actor, can, type GameDetail } from 'zolvery/platform';
import { type App, billing, PLAYERS, seenBy } from '../core/app';
import { HttpError, requireCan } from '../core/http';

/** Loads a game the actor may act on. */
export async function gameFor(
  app: App,
  actor: Actor,
  slug: unknown,
  action: Action = 'game.view',
): Promise<GameDetail> {
  const found = typeof slug === 'string' ? await app.catalog.get(slug) : null;
  const game = found && seenBy(app, actor, found);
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

/** Starts a match the player chose, within their daily allowance. */
export const withinAllowance = <T>(app: App, actor: Actor, work: () => Promise<T>) =>
  billing(app).spend(
    actor,
    'serverMatches',
    work,
    "You've started as many games as you can today. Come back tomorrow.",
  );
