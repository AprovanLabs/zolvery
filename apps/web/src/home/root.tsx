// What the catalog adds at the root of a native app's tab of games.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { browsePath } from 'zolvery/browse';
import { host } from '../app/host';
import { forgetFailure, useRenewFailed } from '../app/renew';
import { restart } from '../app/router';
import { Toast } from '../app/ui';

/** Widths from which the catalog takes two columns, and three. */
const WIDE = 701;
const WIDER = 1100;

const columns = () => {
  if (!host.root) return 1;
  const w = document.documentElement.clientWidth || innerWidth;
  return w >= WIDER ? 3 : w >= WIDE ? 2 : 1;
};
const resized = (l: () => void) => {
  addEventListener('resize', l);
  return () => removeEventListener('resize', l);
};

/** How many columns of games fit. One everywhere but at the root of a native app. */
export const useColumns = () => useSyncExternalStore(resized, columns, () => 1);

let asked = false;
/** Whether search was asked for from another page. */
export const searchAsked = () => asked;
export const searchOpened = () => {
  asked = false;
};

/**
 * Answers the app's call for search while the catalog is loaded. Without
 * `open`, search opens on the home page.
 */
export function useAskedSearch(ready: boolean, open?: () => void) {
  const now = useRef(open);
  now.current = open;
  useEffect(() => {
    if (!ready || !host.root) return;
    return host.root.onSearch(() => {
      if (now.current) now.current();
      else {
        asked = true;
        restart(browsePath({ all: true }));
      }
      return true;
    });
  }, [ready]);
}

/** Says that pulling to refresh failed. */
export function Stale() {
  return useRenewFailed() ? (
    <Toast alert lasts={5000} onClose={forgetFailure}>
      Couldn't refresh. Check your connection and try again.
    </Toast>
  ) : null;
}
