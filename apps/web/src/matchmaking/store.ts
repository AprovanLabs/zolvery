// This player's search for others, shared by every part of the page that shows it.
import { useEffect, useSyncExternalStore } from 'react';
import {
  MATCHMAKING_LIMITS as L,
  MATCHMAKING_FLAG,
  type MatchAnswer,
  type MatchSearch,
  type MatchWishes,
  offered,
} from 'zolvery/platform';
import { api, useSession } from '../app/api';
import { host } from '../app/host';
import { recall, remember } from '../app/memory';
import { onRenew } from '../app/renew';

export interface Held {
  who: string | null;
  search: MatchSearch | null;
  /** When `search` arrived. */
  at: number;
  /** True while the last attempt to ask failed. */
  lost: boolean;
  error: Error | null;
}

const NONE: Held = { who: null, search: null, at: 0, lost: false, error: null };
let held = NONE;
/** Counts changes, so an answer asked for before one is dropped. */
let turn = 0;
const listeners = new Set<() => void>();

function set(next: Held) {
  held = next;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

const take = (who: string, search: MatchSearch) =>
  set({ who, search, at: Date.now(), lost: false, error: null });

export async function ask(who: string) {
  if (held.who !== who) {
    turn++;
    set({ ...NONE, who });
  }
  const mine = turn;
  try {
    const s = await api<MatchSearch>('/matchmaking');
    if (mine === turn && held.who === who) take(who, s);
  } catch (e) {
    if (mine === turn && held.who === who) set({ ...held, lost: true, error: e as Error });
  }
}

async function change(path: string, body: object, heard?: (s: MatchSearch) => void) {
  const who = held.who;
  turn++;
  const s = await api<MatchSearch>(path, body);
  turn++;
  heard?.(s);
  if (who && held.who === who) take(who, s);
  return s;
}

export const WISHES = 'matchmaking.wishes';
const SEEN = 'matchmaking.seen';

/** The table a search from this page found at once. */
export let atOnce: string | null = null;
export async function look(wishes: MatchWishes) {
  remember(WISHES, wishes);
  return change('/matchmaking', wishes, (s) => {
    atOnce = s.state.kind === 'matched' ? s.state.table : null;
  });
}
/** The offer this page accepted last. */
export let agreed: string | null = null;
export function answer(offer: string, accept: boolean) {
  agreed = accept ? offer : null;
  return change('/matchmaking/answer', { offer, accept } satisfies MatchAnswer);
}
export const leave = () => change('/matchmaking/leave', {});

/** Whether this device has shown the player their matched table. */
export const seen = (table: string) => recall<string>(SEEN) === table;
export function markSeen(table: string) {
  if (seen(table)) return;
  remember(SEEN, table);
  set({ ...held });
}

/** How long until the next question, or null when nothing is awaited. */
export function pause(s: MatchSearch | null, hidden: boolean): number | null {
  if (!s) return 10_000;
  if (s.state.kind === 'offer') return hidden ? L.pollMs : 1500;
  if (s.state.kind === 'matched' && s.state.arriving) return L.pollMs;
  if (s.state.kind !== 'waiting') return null;
  // A search for turns over days may wait for hours.
  if (s.wishes?.pace === 'unhurried') return 15_000;
  // Hidden pages keep a live search going, less often.
  return hidden ? 10_000 : L.pollMs;
}

/** Whether this player is offered matchmaking here. */
export function useOffered() {
  const { flags, offline } = useSession();
  return !!flags?.includes(MATCHMAKING_FLAG) && !offline && !host.chat;
}

/** The account whose search this page follows, or null. */
export function useSeeker() {
  const { actor } = useSession();
  return useOffered() && offered(actor, 'table.match') ? actor.id : null;
}

export function useSearchHeld(who: string | null): Held {
  const now = useSyncExternalStore(
    subscribe,
    () => held,
    () => NONE,
  );
  return who && now.who === who ? now : NONE;
}

/** Keeps the search current while mounted. */
export function useFollow(who: string | null) {
  useEffect(() => {
    if (!who) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    let asking = false;
    const plan = () => {
      clearTimeout(timer);
      if (!live || asking) return;
      const wait = pause(held.who === who ? held.search : null, document.hidden);
      if (wait !== null) timer = setTimeout(go, wait);
    };
    const go = async () => {
      if (asking) return;
      asking = true;
      clearTimeout(timer);
      await ask(who);
      asking = false;
      plan();
    };
    const back = () => {
      if (!document.hidden) void go();
    };
    const off = subscribe(plan);
    const unwake = host.onWake?.(() => void go());
    const unrenew = onRenew(() => ask(who));
    document.addEventListener('visibilitychange', back);
    void go();
    return () => {
      live = false;
      clearTimeout(timer);
      off();
      unwake?.();
      unrenew();
      document.removeEventListener('visibilitychange', back);
    };
  }, [who]);
}
