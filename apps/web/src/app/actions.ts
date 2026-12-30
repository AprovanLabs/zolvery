import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { explain } from './api';

/** Runs one action at a time and keeps its error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  /** Resolves to whether the work succeeded. */
  const run = useCallback(async (work: () => Promise<unknown>) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (e) {
      setError(explain(e));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

/** Whether a media query matches. */
export function useMedia(query: string) {
  const watch = useCallback(
    (l: () => void) => {
      const q = matchMedia(query);
      q.addEventListener('change', l);
      return () => q.removeEventListener('change', l);
    },
    [query],
  );
  return useSyncExternalStore(watch, () => matchMedia(query).matches);
}
