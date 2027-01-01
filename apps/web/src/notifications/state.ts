// Whether this device gets notifications, shared by every control.
import { useEffect, useSyncExternalStore } from 'react';
import { can } from 'zolvery/platform';
import { useSession } from '../app/api';
import { type AlertsState, host } from '../app/host';
import { recall, remember } from '../app/memory';

const LAST = 'alerts.last';

let held: { who: string | null; state: AlertsState | null } = { who: null, state: null };
let asking: Promise<void> | null = null;
let asked = 0;
/** The change under way. Checks wait for it, so none answers from before it. */
let turning: Promise<unknown> | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function set(who: string | null, state: AlertsState | null) {
  held = { who, state };
  if (who && state) remember(LAST, { who, state });
  for (const l of listeners) l();
}

function ask(who: string) {
  const alerts = host.alerts;
  const mine = ++asked;
  asking = (alerts ? alerts.state(who) : Promise.resolve<AlertsState>('none')).then(
    (s) => {
      if (mine === asked) set(who, s);
    },
    () => {
      // Offline or unavailable. The next control to appear asks again.
      if (mine === asked) set(null, null);
    },
  );
  return asking;
}

/** `again` asks anew, but only when something has asked before. */
export function look(who: string, again = false) {
  if (again ? held.who !== who : held.who === who) return asking;
  if (held.who !== who) set(who, null);
  if (turning) {
    asking = turning.then(() => ask(who));
    return asking;
  }
  return ask(who);
}

/** What this device last said for `who`, so that what depends on it can be drawn at once. */
function guessed(who: string): AlertsState | null {
  const last = recall<{ who: string; state: AlertsState }>(LAST);
  return last?.who === who ? last.state : null;
}

/** Null while unknown. `guess` answers with what was last seen until then. */
export function useAlerts(ask = true, guess = false): AlertsState | null {
  const { actor, offline } = useSession();
  const who = !offline && can(actor, 'account.notify') ? actor.id : null;
  const now = useSyncExternalStore(subscribe, () => held);
  useEffect(() => {
    if (who && ask) void look(who);
  }, [who, ask]);
  if (!who) return null;
  const state = now.who === who ? now.state : null;
  return state ?? (guess && ask && host.alerts ? guessed(who) : null);
}

/** Call straight from a tap. Resolves to whether notifications are now as asked. */
export async function turn(who: string, on: boolean) {
  const alerts = host.alerts;
  if (!alerts) return false;
  asked++;
  const change = on ? alerts.enable(who) : alerts.disable(who).then(() => true);
  const over = change.catch(() => {});
  turning = over;
  let done = false;
  try {
    done = await change;
  } finally {
    if (turning === over) turning = null;
    asked++;
    if (done) set(who, on ? 'on' : 'off');
    else if (on || held.state === null) {
      if (held.who !== who) set(who, null);
      await ask(who);
    }
  }
  return done;
}
