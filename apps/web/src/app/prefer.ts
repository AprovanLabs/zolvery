// Choices a player makes once for every game, kept on this device.
import { useSyncExternalStore } from 'react';
import {
  type BotDelay,
  DEFAULT_SPEED,
  hurried,
  type Preferences,
  preferencesOf,
  type Speed,
} from 'zolvery/runtime';
import { recall, remember } from './memory';

const listeners = new Set<() => void>();
let held: Preferences | null = null;

export const preferred = (): Preferences => {
  held ??= preferencesOf(recall('prefer'));
  return held;
};

export function prefer(p: Preferences) {
  held = { ...preferred(), ...preferencesOf(p) };
  remember('prefer', held);
  for (const l of listeners) l();
}

/** Follows a choice made in another tab. */
const elsewhere = (e: StorageEvent) => {
  if (e.key !== 'zolvery.prefer') return;
  held = null;
  for (const l of listeners) l();
};

export const watchPreferences = (l: () => void) => {
  if (!listeners.size && typeof addEventListener === 'function')
    addEventListener('storage', elsewhere);
  listeners.add(l);
  return () => {
    listeners.delete(l);
    if (!listeners.size && typeof removeEventListener === 'function')
      removeEventListener('storage', elsewhere);
  };
};

export const speed = (): Speed => preferred().speed ?? DEFAULT_SPEED;
export const useSpeed = () => useSyncExternalStore(watchPreferences, speed, speed);

/** Whether the app and its games draw with stronger contrast. */
export const contrast = () => preferred().contrast === true;
export const useContrast = () => useSyncExternalStore(watchPreferences, contrast, contrast);

/** Marks the page with `data-contrast` while that choice is on. `app.css` follows it. */
export function showContrast() {
  const show = () => document.documentElement.toggleAttribute('data-contrast', contrast());
  show();
  watchPreferences(show);
}

let testing = false;

/**
 * Lets browser tests hurry bots and animations. `dev` comes from the server,
 * which sets it only in development, and tests mark the window themselves.
 */
export function allowHurry(dev: boolean | undefined) {
  testing = dev === true && (window as Window & { zolveryHurry?: unknown }).zolveryHurry === true;
}

/** Whether bots and animations run at the pace of browser tests. */
export const hurry = (at: Speed = speed()) => hurried({ speed: at, hurry: testing });

/** How long bots wait between moves, read afresh before each one. */
export const botDelay: BotDelay = { speed, hurry: () => hurry() };

export const SPEED_OPTIONS: { value: Speed; label: string }[] = [
  { value: 'relaxed', label: 'Relaxed' },
  { value: 'brisk', label: 'Brisk' },
  { value: 'fast', label: 'Fast' },
];
