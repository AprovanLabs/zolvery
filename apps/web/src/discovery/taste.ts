// What this player would rather not be offered. Dismissals stay on this device.
import { useSyncExternalStore } from 'react';
import type { GameSummary } from 'zolvery/platform';
import { api, shared, useLoad, useSession } from '../app/api';
import { recall, remember } from '../app/memory';
import { onRenew } from '../app/renew';

const KEY = 'dismissed';
const KEPT = 200;
const listeners = new Set<() => void>();
let held: readonly string[] | null = null;

function read(): readonly string[] {
  if (!held) {
    const r = recall<unknown>(KEY);
    held = Array.isArray(r) ? r.filter((s): s is string => typeof s === 'string') : [];
  }
  return held;
}
function write(next: string[]) {
  held = next.slice(-KEPT);
  remember(KEY, held);
  for (const l of listeners) l();
}
onRenew(() => {
  const was = read();
  held = null;
  if (read().join() === was.join()) held = was;
  else for (const l of listeners) l();
});
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useTaste() {
  const { actor } = useSession();
  const dismissed = useSyncExternalStore(subscribe, read);
  return {
    dismissed,
    /** Games not to suggest. The server already leaves out blocked makers. */
    skip: (g: GameSummary) => dismissed.includes(g.slug) || (!!actor.id && g.ownerId === actor.id),
    dismiss: (slug: string) => write([...read().filter((s) => s !== slug), slug]),
    restore: (slug?: string) => write(slug ? read().filter((s) => s !== slug) : []),
  };
}

/** The catalog, shared by everything on a game page that suggests games. */
export const catalog = shared(
  () => api<GameSummary[]>('/games').catch(() => [] as GameSummary[]),
  60_000,
);

export function useCatalog(): GameSummary[] {
  const { actor } = useSession();
  const key = actor.id ?? '';
  const loaded = useLoad(key, () => catalog.get(key));
  return loaded.status === 'ready' ? loaded.data : [];
}
