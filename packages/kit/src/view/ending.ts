// What the result of a match waits for inside a frame.
import { useLayoutEffect, useRef } from 'react';
import type { Observation } from '../api';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import { BRIDGE_HOLD, type HoldCall } from '../runtime/ending';
import { attended } from './prefer';

/** Gathers what is still being shown and tells the host whether the result must wait. */
export function holds(tell: (call: HoldCall) => void) {
  const all = new Set<{ current: boolean }>();
  let asked = false;
  let over: boolean | null = null;
  let end: number | null = null;
  let due = false;
  const held = () => [...all].some((h) => h.current);
  const settle = () => {
    if (end === null || held()) return;
    tell({ seq: end, hold: false });
    end = null;
  };
  // One hold may give way to another in the same commit, so look afterward.
  const changed = () => {
    if (end === null || due) return;
    due = true;
    queueMicrotask(() => {
      due = false;
      settle();
    });
  };
  return {
    changed,
    join(h: { current: boolean }) {
      all.add(h);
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
      if (!over) end = null;
      else if (was === false && asked) {
        end = seq;
        if (held()) tell({ seq, hold: true });
        else settle();
      }
    },
    reset() {
      over = null;
      end = null;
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

const frame = holds(tell);

/**
 * Holds back the result of a match while `busy` says its last moves are still
 * being shown. Recaps of the whole match leave this off.
 */
export function useHold(busy: boolean): void {
  const on = useRef(busy);
  useLayoutEffect(() => frame.join(on), []);
  useLayoutEffect(() => {
    on.current = busy;
    if (!busy) frame.changed();
  }, [busy]);
}

/** Answers the host when the match ends. Belongs above the view, so its holds are known. */
export function useEnding(o: Observation): void {
  const over = !!o.result;
  useLayoutEffect(() => frame.reset, []);
  useLayoutEffect(() => frame.seen(o), [over]);
}
