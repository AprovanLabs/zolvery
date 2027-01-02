// Notifications in a browser, through web push and the service worker.
import { type NotificationState, notificationTag, type Subscribe } from 'zolvery/platform';
import { api } from '../src/app/api';
import type { Alerts, AlertsState } from '../src/app/host';
import { forget, recall, remember } from '../src/app/memory';
import { serving, workerFor } from './client';

const ON = 'alerts.on';
/** Players who turned notifications on here, kept after they sign out. */
const WANTED = 'alerts.wanted';
const MOST_WANTED = 5;
const FAILED = "Couldn't turn on notifications. Try again.";
const UPDATING = 'Zolvery is updating. Try again in a moment.';
/** Said when the browser refused without asking. */
export const UNASKED = "Couldn't ask for permission. Try again later.";
/** No one answers a question about permission this fast. */
const AT_ONCE_MS = 500;
/** How long a refusal that left the permission undecided still counts as unasked. */
const UNDECIDED_MS = 2000;
/** How long to leave a failed attempt to register again before the next. */
const REST_MS = 10 * 60_000;

const pushes = () => 'PushManager' in window && 'Notification' in window;
/** Safari and other iPhone browsers, which can add a site to the Home Screen. */
const iosBrowser = () =>
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
  /Safari\//.test(navigator.userAgent);

const decode = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const encode = (b: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const send = (s: PushSubscription) =>
  api<NotificationState>('/notifications', { transport: 'web', ...s.toJSON() } as Subscribe);

const wanting = (): string[] => {
  const all = recall<unknown>(WANTED);
  return Array.isArray(all) ? all.filter((w): w is string => typeof w === 'string') : [];
};
const wants = (who?: string) => !!who && wanting().includes(who);
function want(who: string | undefined, on: boolean) {
  if (!who || wants(who) === on) return;
  const rest = wanting().filter((w) => w !== who);
  const next = on ? [...rest, who].slice(-MOST_WANTED) : rest;
  if (next.length) remember(WANTED, next);
  else forget(WANTED);
}

// One change at a time, in this tab and across tabs, so that a check never
// takes a registration under way for an abandoned one.
let queue: Promise<unknown> = Promise.resolve();
function alone<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(() =>
    navigator.locks ? (navigator.locks.request('zolvery-alerts', work) as Promise<T>) : work(),
  );
  queue = next.catch(() => {});
  return next;
}

async function drop(r: ServiceWorkerRegistration, s: PushSubscription | null) {
  forget(ON);
  await s?.unsubscribe().catch(() => {});
  for (const n of await r.getNotifications().catch(() => [])) n.close();
  await (navigator as { clearAppBadge?(): Promise<void> }).clearAppBadge?.().catch(() => {});
}

async function register(key: string) {
  const r = await workerFor(true);
  if (!r) throw new Error(UPDATING);
  let s = await r.pushManager.getSubscription();
  const held = s?.options?.applicationServerKey;
  if (s && held && encode(held) !== key) {
    await s.unsubscribe();
    s = null;
  }
  try {
    s ??= await r.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decode(key),
    });
  } catch {
    throw new Error(FAILED);
  }
  try {
    await send(s);
  } catch (e) {
    await drop(r, s);
    throw e;
  }
  remember(ON, true);
}

let restUntil = 0;

/** Registers again for a player who turned notifications on here before. */
async function restore(key: string) {
  if (Date.now() < restUntil) return false;
  try {
    await register(key);
    return true;
  } catch {
    restUntil = Date.now() + REST_MS;
    return false;
  }
}

async function check(who?: string): Promise<AlertsState> {
  const r = await workerFor(false);
  if (!r) return 'none';
  const s = await r.pushManager.getSubscription();
  if (Notification.permission !== 'granted') {
    if (s) {
      await api('/notifications/off', {}).catch(() => {});
      await drop(r, s);
    }
    return Notification.permission === 'denied' ? 'blocked' : 'off';
  }
  const now = await api<NotificationState>('/notifications');
  if (now.on && s) {
    remember(ON, true);
    want(who, true);
    return 'on';
  }
  // One side forgot the other, as when a session ends.
  if (now.on) await api('/notifications/off', {});
  if (wants(who)) {
    if (await restore(now.key)) return 'on';
    if (recall(ON)) await drop(r, await r.pushManager.getSubscription());
    return 'off';
  }
  if (s || recall(ON)) await drop(r, s);
  return 'off';
}

/** Settles once an attempt to turn notifications on is over. */
let enabling: Promise<unknown> | null = null;

async function enable(who?: string) {
  const before = Notification.permission;
  const began = Date.now();
  // Browsers ask only straight after a tap, so this comes first.
  const allowed = await Notification.requestPermission();
  if (allowed !== 'granted') {
    // Chrome refuses this way when it can't find the Android app that should ask.
    const took = Date.now() - began;
    const undecided = allowed === 'denied' && Notification.permission === 'default';
    if (before === 'default' && took < (undecided ? UNDECIDED_MS : AT_ONCE_MS))
      throw new Error(UNASKED);
    return false;
  }
  await alone(async () => {
    const { key } = await api<NotificationState>('/notifications');
    await register(key);
    restUntil = 0;
    want(who, true);
  });
  return true;
}

export const webAlerts: Alerts = {
  known: () => recall<boolean>(ON) === true,
  wanted: wants,

  async state(who): Promise<AlertsState> {
    if (!serving()) return 'none';
    if (!pushes()) return iosBrowser() ? 'install' : 'none';
    await enabling;
    return alone(() => check(who));
  },

  enable(who) {
    const going = enable(who);
    const over = going.catch(() => {});
    enabling = over;
    void over.then(() => {
      if (enabling === over) enabling = null;
    });
    return going;
  },

  disable: (who) =>
    alone(async () => {
      await api('/notifications/off', {});
      want(who, false);
      const r = await workerFor(false);
      if (r) await drop(r, await r.pushManager.getSubscription());
      forget(ON);
    }),

  async forget() {
    if (!serving() || !pushes()) return;
    await alone(async () => {
      const r = await workerFor(false);
      if (r) await drop(r, await r.pushManager.getSubscription());
    });
  },

  badge(n) {
    (navigator as { setAppBadge?(n: number): Promise<void> }).setAppBadge?.(n)?.catch(() => {});
  },

  async seen(table) {
    const r = await workerFor(false);
    for (const n of (await r?.getNotifications({ tag: notificationTag(table) })) ?? []) n.close();
  },
};
