// The player's preferences inside a frame.
import { useSyncExternalStore } from 'react';
import { type Preferences, preferencesOf } from '../runtime/prefer';

let held: Preferences = {};
let save: ((p: Preferences) => void) | null = null;
const listeners = new Set<() => void>();

/** Takes in what the host sent. A choice made in this frame wins over later copies. */
export function receive(given: unknown, keep: (p: Preferences) => void) {
  if (save || !given) return;
  held = preferencesOf(given);
  save = keep;
}

/** False in frames mounted only to be measured, where nothing should happen by itself. */
export const attended = () => save !== null;

export function prefer(p: Preferences) {
  held = { ...held, ...p };
  save?.(p);
  for (const l of listeners) l();
}

const listen = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const usePreferences = () =>
  useSyncExternalStore(
    listen,
    () => held,
    () => held,
  );
