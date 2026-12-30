// The viewer's rating of each game, shared by the prompt and the About section.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { can, type GameDetail, type MyRating, type Rating } from 'zolvery/platform';
import { api, explain, useSession } from '../app/api';

const known = new Map<string, MyRating>();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const ratingPath = (slug: string) => `/games/${encodeURIComponent(slug)}/rating`;
const keyOf = (who: string, slug: string) => `${who} ${slug}`;

function keep(key: string, value: MyRating) {
  known.set(key, value);
  for (const l of listeners) l();
}

// Ratings go one at a time, so a quick second choice is kept and arrives last.
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

export async function loadRating(who: string, slug: string) {
  await queue;
  const got = await api<MyRating>(ratingPath(slug));
  if (!waiting) keep(keyOf(who, slug), got);
}

async function rate(who: string, slug: string, rating: Rating) {
  const key = keyOf(who, slug);
  keep(key, { can: true, rating });
  waiting++;
  const sent = queue.then(() => api<MyRating>(ratingPath(slug), rating));
  queue = sent.catch(() => {});
  try {
    const got = await sent;
    if (waiting === 1) keep(key, got);
  } finally {
    waiting--;
  }
}

/** The viewer's rating, or null while unknown or when they can't rate. */
export function useRating(game: GameDetail) {
  const { actor } = useSession();
  const who = can(actor, 'game.rate', game) ? actor.id : null;
  const key = who && keyOf(who, game.slug);
  const value = useSyncExternalStore(subscribe, () => (key ? known.get(key) : undefined));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (who) loadRating(who, game.slug).catch(() => {});
  }, [who, game.slug]);
  if (!who || !value) return null;
  return {
    ...value,
    error,
    give(rating: Rating) {
      setError(null);
      rate(who, game.slug, rating).catch((e) => {
        setError(explain(e));
        loadRating(who, game.slug).catch(() => {});
      });
    },
  };
}
