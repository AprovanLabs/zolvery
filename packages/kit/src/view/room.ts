// How tall a space the host gives this view. Asked for only when a board fills it.
import { useSyncExternalStore } from 'react';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import { BRIDGE_ROOM, readRoom, readShape } from '../runtime/room';

let room = 0;
let portrait: boolean | null = null;
let asked = false;
const listeners = new Set<() => void>();

export function hearRoom(v: unknown) {
  const h = readRoom(v) || room;
  const p = readShape(v) ?? portrait;
  if (h === room && p === portrait) return;
  room = h;
  portrait = p;
  for (const l of listeners) l();
}

export const roomNow = () => room;
/** Whether the host's window is taller than wide, or null when the host hasn't said. */
export const portraitNow = () => portrait;

/** Calls `l` whenever the space changes. */
export function watchRoom(l: () => void) {
  listeners.add(l);
  if (!asked) {
    asked = true;
    const tools = (globalThis as { tools?: any }).tools;
    Promise.resolve()
      .then(() => tools?.[BRIDGE_NAMESPACE]?.[BRIDGE_ROOM]({}))
      .then(hearRoom, () => undefined);
  }
  return () => {
    listeners.delete(l);
  };
}

/**
 * The height in pixels a view may fill on this screen, and whether the screen
 * is taller than wide. For a view that lays itself out to fill the screen,
 * such as one large card. Use it with `<Board fill={false}>`.
 */
export function useRoom(): { height: number; portrait: boolean } {
  const height = useSyncExternalStore(watchRoom, roomNow, roomNow);
  const tall = useSyncExternalStore(watchRoom, portraitNow, portraitNow);
  return { height: height || 560, portrait: tall ?? true };
}
