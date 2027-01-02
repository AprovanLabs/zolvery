// Games a player keeps close. Accounts keep them on the server; everyone else
// keeps them on the device and hands them over on signing in.

import { ENTITLEMENTS } from './entitlements';
import { usedUpWords } from './plans';

/** Most games one player keeps as favorites. */
export const FAVORITES_MAX = ENTITLEMENTS['game.favorites'].most;

/** Said when a player has no room for another favorite. */
export const FAVORITES_FULL = usedUpWords('game.favorites', FAVORITES_MAX);

/** Whether `v` could be the slug of a game. */
export const isSlug = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(v);

/**
 * `GET /api/favorites`, and the answer to every change. Holds only games the
 * player can find in the catalog now.
 */
export interface Favorites {
  /** The account these belong to. */
  account: string;
  /** Slugs, most recently added first. */
  games: string[];
}

/**
 * `POST /api/favorites`. Adds favorites kept on a device before signing in.
 * Games that are gone, and any past the limit, are left out.
 */
export interface AdoptFavorites {
  /** The account the page believes is signed in. Another one is refused. */
  account: string;
  /** Slugs, most recently added first. */
  games: string[];
}

/** `POST /api/favorites/:slug` */
export interface SetFavorite {
  account: string;
  on: boolean;
}

/**
 * The current slug for each slug a game had before, from `formerly` on
 * first-party games. A slug in use now is never taken for an old one.
 */
export function formerSlugs(
  games: readonly { slug: string; formerly?: readonly string[] }[],
): Map<string, string> {
  const now = new Set(games.map((g) => g.slug));
  const out = new Map<string, string>();
  for (const g of games)
    for (const old of g.formerly ?? []) if (!now.has(old) && !out.has(old)) out.set(old, g.slug);
  return out;
}

/** Slugs brought up to date, each once, in the order given. */
export function currentSlugs(
  slugs: readonly string[],
  former: ReadonlyMap<string, string>,
): string[] {
  return [...new Set(slugs.map((s) => former.get(s) ?? s))];
}
