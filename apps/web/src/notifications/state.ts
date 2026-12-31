// Whether this device gets notifications, shared by every control.
import { useEffect, useSyncExternalStore } from 'react';
import { can, type Table } from 'zolvery/platform';
import { useSession } from '../app/api';
import { type AlertsState, host } from '../app/host';

let held: { who: string | null; state: AlertsState | null } = { who: null, state: null };
let asking: Promise<void> | null = null;
let asked = 0;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function set(who: string | null, state: AlertsState | null) {
  held = { who, state };
  for (const l of listeners) l();
}

/** `again` asks anew, but only when something has asked before. */
export function look(who: string, again = false) {
  if (again ? held.who !== who : held.who === who) return asking;
  if (held.who !== who) set(who, null);
  const alerts = host.alerts;
  const mine = ++asked;
  asking = (alerts ? alerts.state() : Promise.resolve<AlertsState>('none')).then(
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

/** Null while unknown. */
export function useAlerts(ask = true): AlertsState | null {
  const { actor, offline } = useSession();
  const who = !offline && can(actor, 'account.notify') ? actor.id : null;
  const now = useSyncExternalStore(subscribe, () => held);
  useEffect(() => {
    if (who && ask) void look(who);
  }, [who, ask]);
  return who && now.who === who ? now.state : null;
}

/** Call straight from a tap. Resolves to whether notifications are now as asked. */
export async function turn(who: string, on: boolean) {
  const alerts = host.alerts;
  if (!alerts) return false;
  if (!on) {
    await alerts.disable();
    asked++;
    set(who, 'off');
    return true;
  }
  if (await alerts.enable()) {
    asked++;
    set(who, 'on');
    return true;
  }
  await look(who, true);
  return false;
}

const moved = new Set<string>();

/** Whether this match may bring an offer of notifications. */
export function mayOffer(t: Table, me: string | null): boolean {
  const o = t.match?.observation;
  return (
    !!t.pace &&
    t.status === 'playing' &&
    !!o &&
    o.me !== null &&
    !o.result &&
    (!!t.invitation?.open || t.players.some((p) => p.id !== me))
  );
}

/** Whether to offer notifications: the viewer has moved in this match and waits on someone. */
export function offers(t: Table, me: string | null): boolean {
  if (!mayOffer(t, me)) return false;
  const m = t.match!;
  const o = m.observation;
  if (t.mover === o.me) moved.add(m.id);
  return moved.has(m.id) && !m.botting && !o.turn.includes(o.me!);
}
