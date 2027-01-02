// Whether voice navigation is on in this browser. It lives apart from the rest
// of voice control, which loads only for players who use it.
import { useSyncExternalStore } from 'react';
import type { VoiceReader } from 'zolvery/platform';
import { forget, recall, remember } from '../../app/memory';

/** Who turned voice navigation on here, and which reader of their words they agreed to. */
export interface Navigating {
  account: string;
  reader: VoiceReader;
}

const KEY = 'voice.navigate';
const read = (): Navigating | null => {
  const k = recall<Navigating>(KEY);
  return k && typeof k.account === 'string' && typeof k.reader === 'string' ? k : null;
};
let kept = read();
const watchers = new Set<() => void>();
const tell = () => {
  for (const w of watchers) w();
};
const elsewhere = (e: StorageEvent) => {
  if (e.key !== `zolvery.${KEY}` && e.key !== null) return;
  kept = read();
  tell();
};
const watch = (fn: () => void) => {
  if (!watchers.size) addEventListener('storage', elsewhere);
  watchers.add(fn);
  return () => {
    watchers.delete(fn);
    if (!watchers.size) removeEventListener('storage', elsewhere);
  };
};
const now = () => kept;

export const useNavigating = () => useSyncExternalStore(watch, now, now);

export function keepNavigating(next: Navigating | null) {
  kept = next;
  if (next) remember(KEY, next);
  else forget(KEY);
  tell();
}
