// The players the viewer blocked, shared by every control on the page.
import { useEffect, useSyncExternalStore } from 'react';
import { type BlockAuthor, type Blocked, can } from 'zolvery/platform';
import { api, useSession } from '../app/api';
import { setPicture } from '../app/pictures';
import type { About } from './index';

type State = { who: string | null; list: Blocked[] | null; error: string | null };
let state: State = { who: null, list: null, error: null };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export async function loadBlocks(who: string) {
  set({ who, list: state.who === who ? state.list : null, error: null });
  try {
    const list = await api<Blocked[]>('/blocks');
    if (state.who === who) set({ who, list, error: null });
  } catch (e) {
    if (state.who === who) set({ ...state, error: (e as Error).message });
  }
}

const changers = new Set<() => void>();
/** Hears that the viewer blocked or unblocked someone. */
export function onBlocksChanged(fn: () => void) {
  changers.add(fn);
  return () => void changers.delete(fn);
}
/** Loads the list again after it changed here. */
export async function blocksChanged(who: string) {
  await loadBlocks(who);
  for (const fn of changers) fn();
}

export async function setBlocked(who: string, player: string, blocked: boolean) {
  await api(`/blocks/${encodeURIComponent(player)}`, { blocked });
  setPicture(player, blocked ? null : undefined);
  await blocksChanged(who);
}

/** Blocks the author of an entry on a judged board, whom the viewer may not know. */
export async function blockAuthor(who: string, target: BlockAuthor['target']) {
  const body: BlockAuthor = { target };
  await api('/blocks', body);
  await loadBlocks(who);
}

/** Null while loading or when the viewer can't block. */
export function useBlocks() {
  const { actor } = useSession();
  const who = can(actor, 'player.block') ? actor.id : null;
  const now = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (who && (state.who !== who || state.error)) void loadBlocks(who);
  }, [who]);
  const mine = who && now.who === who ? now : null;
  return {
    list: mine?.list ?? null,
    error: mine?.error ?? null,
    has: (id: string | null | undefined) => !!id && !!mine?.list?.some((b) => b.id === id),
    reload: () => who && loadBlocks(who),
    changed: () => who && blocksChanged(who),
    set: (id: string, on: boolean) => setBlocked(who!, id, on),
    author: (target: BlockAuthor['target']) => blockAuthor(who!, target),
  };
}

/** The resource `can()` judges a target by. An AI suggestion belongs to whoever received it. */
export const resourceOf = (about: About, viewer: string | null) => ({
  ownerId: about.target.kind === 'ai' || about.own ? viewer : (about.person?.id ?? null),
  ...(about.shared ? { private: true as const, invited: true as const } : {}),
});
