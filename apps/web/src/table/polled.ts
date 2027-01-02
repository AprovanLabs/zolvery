// One shared copy of a list that belongs to the signed-in player, refreshed while anything shows it.
import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../app/api';
import { host } from '../app/host';
import { onRenew } from '../app/renew';

const POLL_MS = 20_000;

export function polled<T>(path: string) {
  const none: T[] = [];
  let held = { who: null as string | null, list: none };
  const listeners = new Set<() => void>();
  let stop: (() => void) | undefined;
  let users = 0;

  const publish = (who: string | null, list: T[]) => {
    if (held.who === who && JSON.stringify(held.list) === JSON.stringify(list)) return;
    held = { who, list };
    for (const l of listeners) l();
  };
  async function load(who: string) {
    if (document.hidden) return;
    try {
      publish(who, await api<T[]>(path));
    } catch {}
  }
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  function watch(who: string) {
    if (users++ === 0) {
      const again = () => void load(who);
      const timer = setInterval(again, POLL_MS);
      document.addEventListener('visibilitychange', again);
      const unwake = host.onWake?.(again);
      // Coming back already wakes it.
      const unrenew = onRenew(async (why) => {
        if (why === 'pulled') publish(who, await api<T[]>(path));
      });
      stop = () => {
        unwake?.();
        unrenew();
        clearInterval(timer);
        document.removeEventListener('visibilitychange', again);
      };
    }
    void load(who);
    return () => {
      if (--users === 0) stop?.();
    };
  }

  return {
    get: () => held,
    publish,
    refresh: () => void (held.who && load(held.who)),
    /** Fetches the list now, failing aloud. */
    async load(who: string) {
      const list = await api<T[]>(path);
      publish(who, list);
      return list;
    },
    /** The list for `who`, empty until it loads or when `who` is null. */
    use(who: string | null): T[] {
      const now = useSyncExternalStore(subscribe, () => held);
      useEffect(() => (who ? watch(who) : undefined), [who]);
      return who && now.who === who ? now.list : none;
    },
  };
}
