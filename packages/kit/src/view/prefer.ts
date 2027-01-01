// The player's preferences inside a frame.
import { useSyncExternalStore } from 'react';
import { HURRY, hurried, type Preferences, preferencesOf, type Speed } from '../runtime/prefer';

let held: Preferences = {};
let save: ((p: Preferences) => void) | null = null;
const listeners = new Set<() => void>();

/** The speed the host last sent. */
let sent: Speed | undefined;
let hurry = false;

/**
 * Takes in what the host sent. A choice made in this frame wins over later
 * copies, except for speed, which only the host sets.
 */
export function receive(given: unknown, keep: (p: Preferences) => void) {
  if (!given) return;
  hurry = hurried(given);
  if (save) {
    const { speed } = preferencesOf(given);
    if (speed === sent) return;
    sent = speed;
    held = { ...held, speed };
    queueMicrotask(() => {
      for (const l of listeners) l();
    });
    return;
  }
  held = preferencesOf(given);
  sent = held.speed;
  save = keep;
}

/** How quickly turns play out. Frames mounted only to be measured go fast. */
export const useSpeed = (): Speed => usePreferences().speed ?? 'fast';

/** Shortens a pause or movement under browser tests. Players get `ms` unchanged. */
export const quicken = (ms: number) => (hurry ? ms * HURRY.scale : ms);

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
