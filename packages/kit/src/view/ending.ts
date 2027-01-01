// What the result of a match waits for inside a frame.
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { Observation } from '../api';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import { BRIDGE_HOLD, HOLD_LIMITS, type HoldCall } from '../runtime/ending';
import { attended } from './prefer';

/**
 * Gathers what is still being shown and tells the host whether the result
 * must wait. `ended` hears inside the view when that result is due.
 */
export function holds(tell: (call: HoldCall) => void, ended?: () => void, stirred?: () => void) {
  const all = new Set<{ current: boolean }>();
  let asked = false;
  let over: boolean | null = null;
  let end: number | null = null;
  let due = false;
  let limit: ReturnType<typeof setTimeout> | undefined;
  const held = () => [...all].some((h) => h.current);
  const drop = () => {
    clearTimeout(limit);
    end = null;
  };
  const release = () => {
    if (end === null) return;
    const seq = end;
    drop();
    if (asked) tell({ seq, hold: false });
    ended?.();
  };
  const settle = () => {
    if (!held()) release();
  };
  // One hold may give way to another in the same commit, so look afterward.
  const changed = () => {
    stirred?.();
    if (end === null || due) return;
    due = true;
    queueMicrotask(() => {
      due = false;
      settle();
    });
  };
  return {
    held,
    changed,
    join(h: { current: boolean }) {
      all.add(h);
      if (h.current) stirred?.();
      if (!asked) {
        asked = true;
        tell({});
      }
      return () => {
        all.delete(h);
        changed();
      };
    },
    /** Takes in the match once its view has rendered. */
    seen({ seq, result }: Pick<Observation, 'seq' | 'result'>) {
      const was = over;
      over = !!result;
      if (!over) drop();
      else if (was === false && (asked || ended)) {
        end = seq;
        if (held() && result?.forfeit === undefined) {
          tell({ seq, hold: true });
          // The host gives up waiting then, so the view does too.
          limit = setTimeout(release, HOLD_LIMITS.most);
        } else release();
      }
    },
    reset() {
      over = null;
      drop();
    },
  };
}

function tell(call: HoldCall) {
  if (!attended()) return;
  const tools = (globalThis as { tools?: any }).tools;
  Promise.resolve()
    .then(() => tools?.[BRIDGE_NAMESPACE]?.[BRIDGE_HOLD](call))
    .catch(() => undefined);
}

const listeners = new Set<() => void>();
const watchers = new Set<() => void>();
const frame = holds(
  tell,
  () => {
    for (const l of [...listeners]) l();
  },
  () => {
    for (const l of [...watchers]) l();
  },
);
const watch = (l: () => void) => {
  watchers.add(l);
  return () => void watchers.delete(l);
};

/** Whether moves are still being shown. */
export const useHolding = () => useSyncExternalStore(watch, frame.held, () => false);

/** Calls `l` when a match that ended in front of the player shows its result. */
export function onEnded(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/**
 * Holds back the result of a match while `busy` says its last moves are still
 * being shown. Recaps of the whole match leave this off.
 */
export function useHold(busy: boolean): void {
  const on = useRef(busy);
  useLayoutEffect(() => frame.join(on), []);
  useLayoutEffect(() => {
    on.current = busy;
    frame.changed();
  }, [busy]);
}

/** Answers the host when the match ends. Belongs above the view, so its holds are known. */
export function useEnding(o: Observation): void {
  const over = !!o.result;
  useLayoutEffect(() => frame.reset, []);
  useLayoutEffect(() => frame.seen(o), [over]);
}
