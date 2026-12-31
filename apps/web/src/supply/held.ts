import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SUPPLY,
  type SupplyGame,
  type SupplyItem,
  type SupplyPage,
  type SupplyState,
} from 'zolvery/platform';
import { api, explain } from '../app/api';
import { chunks, HELD, merge } from './model';

const at = (slug: string) => `/supply/${encodeURIComponent(slug)}`;

export const supplyPage = (
  slug: string,
  state: SupplyState,
  after = 0,
  limit: number = SUPPLY.decide,
) => api<SupplyPage>(`${at(slug)}?state=${state}&after=${after}&limit=${limit}`);

/** Decides any number of items. `step` hears which ones are done. */
export async function decide(
  slug: string,
  ids: readonly number[],
  state: SupplyState,
  step?: (done: number[], game: SupplyGame) => void,
) {
  let game: SupplyGame | null = null;
  for (const part of chunks(ids)) {
    game = await api<SupplyGame>(`${at(slug)}/decide`, { ids: part, state });
    step?.(part, game);
  }
  return game;
}

/** One queue of a game, filled in the background up to `HELD` items. */
export function useHeld(first: SupplyPage, state: SupplyState) {
  const slug = first.game.game;
  const [held, setHeld] = useState({ items: first.items, after: first.after });
  const [failed, setFailed] = useState<string | null>(null);
  const live = useRef(true);
  const loading = useRef(false);
  const { after } = held;
  const want = after !== null && !failed && held.items.length < HELD;

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  useEffect(() => {
    if (!want || loading.current) return;
    loading.current = true;
    supplyPage(slug, state, after).then(
      (p) => {
        loading.current = false;
        if (live.current)
          setHeld((h) => ({ items: merge(h.items, p.items, state), after: p.after }));
      },
      (e) => {
        loading.current = false;
        if (live.current) setFailed(explain(e));
      },
    );
  }, [want, after, slug, state]);

  const take = useCallback((ids: readonly number[]) => {
    const gone = new Set(ids);
    setHeld((h) => ({ ...h, items: h.items.filter((i) => !gone.has(i.id)) }));
  }, []);
  const put = useCallback(
    (items: readonly SupplyItem[]) =>
      setHeld((h) => ({ ...h, items: merge(h.items, items, state) })),
    [state],
  );
  return {
    items: held.items,
    /** Whether the server holds more than this. */
    more: after !== null,
    filling: want,
    failed,
    retry: () => setFailed(null),
    take,
    put,
  };
}
