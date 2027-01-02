// The player's preferences inside a frame.
import { useSyncExternalStore } from 'react';
import { HURRY, hurried, type Preferences, preferencesOf, type Speed } from '../runtime/prefer';

let held: Preferences = {};
let save: ((p: Preferences) => void) | null = null;
const listeners = new Set<() => void>();

/** What the host last sent of the choices only it makes. */
let sent = '';
const hosted = ({ speed, sound, contrast }: Preferences) => `${speed}|${sound}|${contrast}`;
let hurry = false;

/** Marks the page with `data-contrast`, which swaps in the stronger tokens of `tokens.css`. */
function showContrast(on: boolean) {
  if (typeof document !== 'undefined')
    document.documentElement?.toggleAttribute('data-contrast', on);
}

/**
 * Takes in what the host sent. A choice made in this frame wins over later
 * copies, except for speed, sound, and contrast, which only the host sets.
 */
export function receive(given: unknown, keep: (p: Preferences) => void) {
  if (!given) return;
  hurry = hurried(given);
  if (save) {
    const { speed, sound, contrast } = preferencesOf(given);
    const sig = hosted({ speed, sound, contrast });
    if (sig === sent) return;
    sent = sig;
    held = { ...held, speed, sound, contrast };
    showContrast(contrast === true);
    queueMicrotask(() => {
      for (const l of listeners) l();
    });
    return;
  }
  held = preferencesOf(given);
  sent = hosted(held);
  showContrast(held.contrast === true);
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

/** Whether the player wants sounds. */
export const soundOn = () => held.sound ?? true;

/** Whether the player asked for stronger contrast. */
export const contrastOn = () => held.contrast === true;

export const watchPreferences = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const usePreferences = () =>
  useSyncExternalStore(
    watchPreferences,
    () => held,
    () => held,
  );
