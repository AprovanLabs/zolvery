// Which players have a profile picture, asked for in batches and shared by every avatar.
import { useContext, useEffect, useSyncExternalStore } from 'react';
import { PICTURE, type Pictures } from 'zolvery/platform';
import { api, SessionContext } from './api';

/** How long an answer is trusted before an avatar asks again. */
const FRESH = 60_000;
const KEPT = 500;

const known = new Map<string, { picture: string | null; at: number }>();
const wanted = new Set<string>();
const asking = new Set<string>();
const listeners = new Set<() => void>();
let viewer: string | null = null;
/** Counts changes made here, so an older answer can't undo one. */
let turn = 0;
let soon = false;

const tell = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function keep(player: string, picture: string | null) {
  known.delete(player);
  known.set(player, { picture, at: Date.now() });
  if (known.size > KEPT) known.delete(known.keys().next().value!);
}

async function ask(ids: string[]) {
  const began = turn;
  for (const id of ids) asking.add(id);
  try {
    const found = await api<Pictures>(`/pictures?players=${ids.map(encodeURIComponent).join(',')}`);
    if (began !== turn) return;
    for (const id of ids) keep(id, Object.hasOwn(found, id) ? found[id] : null);
    tell();
  } catch {
    // Initials stand in until the next try.
  } finally {
    for (const id of ids) asking.delete(id);
  }
}

function want(player: string, who: string | null) {
  if (who !== viewer) {
    viewer = who;
    turn++;
    known.clear();
    asking.clear();
    tell();
  }
  const k = known.get(player);
  if (asking.has(player) || (k && Date.now() - k.at < FRESH)) return;
  wanted.add(player);
  if (soon) return;
  soon = true;
  setTimeout(() => {
    soon = false;
    const ids = [...wanted];
    wanted.clear();
    for (let i = 0; i < ids.length; i += PICTURE.batch) void ask(ids.slice(i, i + PICTURE.batch));
  }, 10);
}

/** Records a change made on this page. Without `picture`, asks the server again. */
export function setPicture(player: string, picture?: string | null) {
  turn++;
  // Answers dropped for being older are asked for again.
  for (const id of asking) wanted.add(id);
  asking.clear();
  if (picture === undefined) {
    const k = known.get(player);
    if (k) k.at = 0;
    wanted.add(player);
  } else {
    keep(player, picture);
    wanted.delete(player);
  }
  const [next] = wanted;
  if (next) want(next, viewer);
  tell();
}

/** The id of a player's profile picture, or null when there is none to show. */
export function usePicture(player: string | null | undefined): string | null {
  const session = useContext(SessionContext);
  const on = !!player && !!session && !session.offline;
  const who = session?.actor.id ?? null;
  const picture = useSyncExternalStore(
    subscribe,
    () => (on && who === viewer ? (known.get(player)?.picture ?? null) : null),
    () => null,
  );
  useEffect(() => {
    if (on) want(player, who);
  }, [on, player, who]);
  return picture;
}
