// The view's end of the link to other devices.
import type { Json } from '../api';
import type { RunDown } from './link';
import { readLive } from './link';

let role: RunDown | null = null;
let ear: ((d: RunDown) => void) | null = null;

/** Takes a notice from the host. False when it is something else. */
export function hearLive(id: unknown): boolean {
  let d: RunDown | null;
  try {
    d = readLive(id);
  } catch {
    return true;
  }
  if (!d) return false;
  if ('role' in d) role = d;
  ear?.(d);
  return true;
}

export function listenLive(fn: (d: RunDown) => void) {
  ear = fn;
  if (role) fn(role);
  return () => {
    if (ear === fn) ear = null;
  };
}

/** Sends through a frame without crowding it. Messages that can't go are dropped. */
export function uplink(call: (args: object) => Promise<unknown>) {
  let busy = 0;
  return (term: number, live: Record<string, Json>, must = false) => {
    if (busy >= (must ? 6 : 4)) return false;
    busy++;
    const done = () => {
      busy--;
    };
    try {
      call({ term, live }).then(done, done);
    } catch {
      done();
      return false;
    }
    return true;
  };
}
