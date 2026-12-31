// Whether a phone is held sideways, for games that play that way.
import { createContext, useSyncExternalStore } from 'react';

/** Taller windows, such as tablets, have room for the usual page. */
const LOW = 540;

let was = false;
let wide = 0;

/**
 * Whether the window is a phone held sideways. A keyboard that shortens an
 * upright window without changing its width doesn't count.
 */
export function sideways(
  width: number,
  height: number,
  touch: boolean,
  before?: { on: boolean; width: number },
) {
  if (!touch) return false;
  if (before && before.width === width) return before.on;
  return width > height && height <= LOW;
}

function read() {
  if (typeof matchMedia !== 'function') return false;
  const touch = matchMedia('(pointer: coarse)').matches;
  was = sideways(
    window.innerWidth,
    window.innerHeight,
    touch,
    wide ? { on: was, width: wide } : undefined,
  );
  wide = window.innerWidth;
  return was;
}

function watch(l: () => void) {
  addEventListener('resize', l);
  return () => removeEventListener('resize', l);
}

/** True while `allowed` and the phone is held sideways. */
export function useSideways(allowed: boolean) {
  const on = useSyncExternalStore(watch, read, () => false);
  return allowed && on;
}

/** Whether frames inside are shown on a phone held sideways. */
export const Sideways = createContext(false);
