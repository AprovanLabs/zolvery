// How tall a space the host gives this view. Asked for only when a board fills it.
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import { BRIDGE_ROOM, readRoom } from '../runtime/room';

let room = 0;
let asked = false;
const listeners = new Set<() => void>();

export function hearRoom(v: unknown) {
  const h = readRoom(v);
  if (!h || h === room) return;
  room = h;
  for (const l of listeners) l();
}

export const roomNow = () => room;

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
