// How much waits in each area of the moderation page.
import { useEffect, useSyncExternalStore } from 'react';
import type { ModerationArea } from '../app/features';
import { onRecount } from '../app/moderation';
import { moderation } from '../app/registry';

type Counts = Partial<Record<ModerationArea, number>>;

// Kept between pages, so the totals stay put on the way to a subpage.
let counts: Counts = {};
let turn = 0;
const watchers = new Set<() => void>();

async function count() {
  const mine = ++turn;
  const found = await Promise.all(
    moderation.map(
      async (p) => [p.area, p.waiting ? await p.waiting().catch(() => 0) : 0] as const,
    ),
  );
  if (mine !== turn) return;
  const next: Counts = {};
  for (const [area, n] of found) next[area] = (next[area] ?? 0) + n;
  counts = next;
  for (const w of watchers) w();
}

const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};

export const useWaiting = () => useSyncExternalStore(watch, () => counts);

/** Keeps the totals fresh while `at` is open. */
export function useCounting(at: ModerationArea) {
  useEffect(() => {
    void count();
    return onRecount(count);
  }, [at]);
}
