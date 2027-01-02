// One microphone for voice navigation and the voice control of a match. While
// a match listens, its control passes on the commands meant for the app.
import { useSyncExternalStore } from 'react';
import type { Outside } from '../control';
import type { Over } from '../Highlights';
import { type Handed, type Hearing, handedOver, type Recognizer } from '../speech';

/** Voice navigation as a match's control sees it. */
export interface Beside {
  read(heard: string): Outside | null;
  over: Over;
}

interface Shared {
  /** Present while voice navigation runs on this page. */
  beside: Beside | null;
  /** Whether a match's own voice control has the microphone. */
  match: boolean;
}

let state: Shared = { beside: null, match: false };
let mic: { of: Recognizer; mic: Handed } | null = null;
let give: (() => void) | null = null;
/** Whether the last control to let go was listening. Null before any did. */
let carried: boolean | null = null;
const watchers = new Set<() => void>();
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};
const set = (next: Partial<Shared>) => {
  state = { ...state, ...next };
  for (const w of watchers) w();
};

export const useShared = () => useSyncExternalStore(watch, () => state);

export function sharedMic(r: Recognizer): Handed {
  if (mic?.of !== r) {
    mic?.mic.close();
    mic = { of: r, mic: handedOver(r) };
  }
  return mic.mic;
}

/** Starts sharing. `release` lets go of the microphone. Returns the way to stop. */
export function share(beside: Beside, release: () => void) {
  give = release;
  carried = null;
  set({ beside });
  return () => {
    give = null;
    carried = null;
    mic?.mic.close();
    mic = null;
    set({ beside: null });
  };
}

/** Notes whether the control letting go was listening. */
export const carry = (listening: boolean) => {
  carried = listening;
};
/** Whether the next control should listen. `usual` answers when none came before. */
export const carries = (usual: boolean) => carried ?? usual;

let holder: { to: Hearing; hints?: string[] } | null = null;
let end: (() => void) | null = null;
let lent = false;

/**
 * The microphone as a match's control holds it. While a layer is open over
 * the match, voice navigation borrows it and the control stays as it was.
 */
export function matchMic(m: Handed): Recognizer {
  return {
    listen(to, hints) {
      const mine = { to, hints };
      holder = mine;
      if (!lent) end = m.listen(to, hints);
      return () => {
        if (holder !== mine) return;
        holder = null;
        end?.();
        end = null;
      };
    },
  };
}
/** Whether the match's control is listening. */
export const holding = () => !!holder;
/** Lends the match's microphone. Returns the way to give it back. */
export function borrow(m: Handed) {
  lent = true;
  const was = end;
  end = null;
  if (was) m.hand(was);
  return () => {
    lent = false;
    if (holder) end = m.listen(holder.to, holder.hints);
    else m.free();
  };
}

/** A match takes the microphone, or gives it back. */
export const matchHas = (match: boolean) => {
  if (match) give?.();
  if (state.match !== match) set({ match });
};
