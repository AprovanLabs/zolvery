// Choices a player makes once for every game, kept on this device.
import { useSyncExternalStore } from 'react';
import {
  type BotDelay,
  DEFAULT_SPEED,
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

export const watchPreferences = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const speed = (): Speed => preferred().speed ?? DEFAULT_SPEED;
export const useSpeed = () => useSyncExternalStore(watchPreferences, speed, speed);

/** How long bots wait between moves, read afresh before each one. */
export const botDelay: BotDelay = { speed };

export const SPEED_OPTIONS: { value: Speed; label: string }[] = [
  { value: 'relaxed', label: 'Relaxed' },
  { value: 'brisk', label: 'Brisk' },
  { value: 'fast', label: 'Fast' },
];
