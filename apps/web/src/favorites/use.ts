import { useEffect, useSyncExternalStore } from 'react';
import { type Actor, can, type Favorites, type GameSummary } from 'zolvery/platform';
import { api, explain, useSession } from '../app/api';
import { forget, recall, remember } from '../app/memory';
import { createFavorites, type Kept } from './store';

const KEY = 'favorites';

export const favorites = createFavorites({
  read: () => recall<unknown>(KEY),
  write: (games) => (games.length ? remember(KEY, games) : forget(KEY)),
  get: () => api<Favorites>('/favorites'),
  adopt: (account, games) => api<Favorites>('/favorites', { account, games }),
  set: (account, slug, on) =>
    api<Favorites>(`/favorites/${encodeURIComponent(slug)}`, { account, on }),
  explain,
});

addEventListener('storage', (e) => {
  if (e.key === null || e.key === `zolvery.${KEY}`) favorites.reread();
});

/** The account that keeps this player's favorites, or null for this device. */
export const keeper = (actor: Actor) => (can(actor, 'game.favorite') ? actor.id : null);

const WAITING: Kept = { who: undefined, games: [], ready: false, failed: false, problem: null };

/** This player's favorites. `known` are games in view, whose earlier slugs are followed. */
export function useFavorites(known?: readonly GameSummary[]) {
  const who = keeper(useSession().actor);
  const kept = useSyncExternalStore(favorites.subscribe, favorites.get);
  useEffect(() => favorites.open(who), [who]);
  useEffect(() => {
    if (known) favorites.learn(known);
  }, [known, who]);
  const now = kept.who === who ? kept : WAITING;
  return {
    ...now,
    has: (slug: string) => now.games.includes(slug),
    set: favorites.set,
    retry: favorites.load,
  };
}
