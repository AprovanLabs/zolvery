// Notifications in a browser, through web push and the service worker, or through
// the Android app around it when that app shows its own.
import {
  CLIENT_HEADER,
  clientText,
  FCM,
  type LinkPush,
  type NotificationState,
  notificationTag,
  PUSH_LINK,
  type PushLink,
  type Subscribe,
} from 'zolvery/platform';
import { api, markRequests } from '../src/app/api';
import type { Alerts, AlertsState } from '../src/app/host';
import { forget, recall, remember } from '../src/app/memory';
import { ALERTS_CLIENT, appIntent, CLIENT, PUSH_CHALLENGE } from '../src/app/shell';
import { serving, workerFor } from './client';

if (ALERTS_CLIENT && ALERTS_CLIENT !== CLIENT)
  markRequests('/notifications', { [CLIENT_HEADER]: clientText(ALERTS_CLIENT) });

const ON = 'alerts.on';
/** The Android app sharing this browser's session shows notifications itself. */
const LINKED = 'alerts.linked';
/** Until when this device leaves the app's own notifications alone after they failed. */
const SHUNNED = 'alerts.shunned';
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

const linkedTo = (now: NotificationState) => now.on && now.transport === FCM;

/** Leaves the browser's own notifications behind for the app's. */
async function handOver(who?: string): Promise<AlertsState> {
  const r = serving() && pushes() ? await workerFor(false) : null;
  const s = await r?.pushManager.getSubscription();
  if (r && s) await drop(r, s);
  remember(ON, true);
  remember(LINKED, true);
  want(who, true);
  return 'on';
}

async function check(who?: string, known?: NotificationState): Promise<AlertsState> {
  const r = await workerFor(false);
  if (!r) return 'none';
  const s = await r.pushManager.getSubscription();
  if (recall(LINKED)) {
    // Another tab of this browser may be the app's.
    known ??= await api<NotificationState>('/notifications');
    if (linkedTo(known)) return handOver(who);
    forget(LINKED);
  }
  if (Notification.permission !== 'granted') {
    if (s) {
      await api('/notifications/off', {}).catch(() => {});
      await drop(r, s);
    }
    return Notification.permission === 'denied' ? 'blocked' : 'off';
  }
  const now = known ?? (await api<NotificationState>('/notifications'));
  if (linkedTo(now)) return handOver(who);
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

// The Android app's own notifications.

const LINK = PUSH_LINK.linkPath.slice('/api'.length);
const link = (o: Partial<LinkPush>) => api<PushLink>(LINK, o);
/** How long the app has to take up an approval, and the player to answer it. */
const TAKE_MS = 20_000;
const PATIENCE_MS = 3 * 60_000;
/** How soon to look again for the app to collect an approval made unasked. */
const SOON_MS = [3000, 10_000];
const SHUN_MS = 86_400_000;
/** Whether the app around this page takes notifications. Null until asked. */
let native: boolean | null = null;
/** The player an approval was left for unasked. */
let offered: string | null = null;
const watchers = new Set<() => void>();

const shunned = () => (recall<number>(SHUNNED) ?? 0) > Date.now();
/** Leaves an approval the app collects by itself. True when it already has. */
async function offer(challenge: string, who = '') {
  if (offered === who) return false;
  try {
    const { outcome } = await link({ challenge, again: true });
    offered = who;
    if (outcome === 'on') return true;
  } catch {
    return false;
  }
  for (const ms of SOON_MS)
    setTimeout(async () => {
      if (offered !== who || recall(LINKED)) return;
      const now = await api<NotificationState>('/notifications').catch(() => null);
      if (now && linkedTo(now)) for (const w of watchers) w();
    }, ms);
  return false;
}

async function checkApp(challenge: string, who?: string): Promise<AlertsState> {
  const now = await api<NotificationState>('/notifications');
  native = now.transports.includes(FCM) && !shunned();
  if (linkedTo(now)) return handOver(who);
  forget(LINKED);
  if (!native) return serving() && pushes() ? check(who, now) : 'none';
  if (now.on) {
    // Web push from before carries on until the app has taken over.
    const was = serving() && pushes() ? await check(who, now) : 'off';
    if (was !== 'on') {
      if (was === 'none') await api('/notifications/off', {});
      return 'off';
    }
    return (await offer(challenge, who)) ? handOver(who) : 'on';
  }
  if (wants(who) && (await offer(challenge, who))) return handOver(who);
  forget(ON);
  return 'off';
}

/** Resolves after `ms`, or sooner when the player comes back to the page. */
const pause = (ms: number) =>
  new Promise<void>((done) => {
    const over = () => {
      clearTimeout(timer);
      removeEventListener('focus', over);
      done();
    };
    const timer = setTimeout(over, ms);
    addEventListener('focus', over);
  });

async function awaitApp(code: string): Promise<PushLink['outcome']> {
  const began = Date.now();
  let taken = false;
  for (let n = 0; ; n++) {
    await pause(n < 10 ? 600 : 1500);
    // The connection may drop while the app is in front.
    const now = await link({ code }).catch((): PushLink => ({ outcome: 'waiting' }));
    if (now.outcome !== 'waiting') return now.outcome;
    taken ||= !!now.taken;
    if (Date.now() - began > (taken ? PATIENCE_MS : TAKE_MS)) return taken ? 'declined' : 'failed';
  }
}

async function enableApp(challenge: string, who?: string) {
  if (native === null) {
    const now = await api<NotificationState>('/notifications');
    native = now.transports.includes(FCM) && !shunned();
    if (!native) return enable(who);
  }
  const { code } = await link({ challenge });
  if (!code) throw new Error(FAILED);
  location.assign(appIntent(PUSH_LINK.callback, 'on', { code }));
  const outcome = await awaitApp(code);
  if (outcome === 'on') {
    await alone(() => handOver(who));
    return true;
  }
  // The app offers the device's settings itself, so the switch stays usable.
  if (outcome !== 'failed') return false;
  // The next try goes through the browser.
  if (serving() && pushes()) {
    remember(SHUNNED, Date.now() + SHUN_MS);
    native = false;
  }
  throw new Error(FAILED);
}

export const webAlerts: Alerts = {
  known: () => recall<boolean>(ON) === true,
  wanted: wants,

  async state(who): Promise<AlertsState> {
    const challenge = PUSH_CHALLENGE;
    if (challenge) {
      await enabling;
      return alone(() => checkApp(challenge, who));
    }
    if (!serving()) return 'none';
    if (!pushes()) return iosBrowser() ? 'install' : 'none';
    await enabling;
    return alone(() => check(who));
  },

  enable(who) {
    const going = PUSH_CHALLENGE && native !== false ? enableApp(PUSH_CHALLENGE, who) : enable(who);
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
      offered = null;
      const r = serving() && pushes() ? await workerFor(false) : null;
      if (r) await drop(r, await r.pushManager.getSubscription());
      forget(ON);
      forget(LINKED);
    }),

  async forget() {
    offered = null;
    if (recall(LINKED)) {
      forget(LINKED);
      forget(ON);
    }
    if (!serving() || !pushes()) return;
    await alone(async () => {
      const r = await workerFor(false);
      if (r) await drop(r, await r.pushManager.getSubscription());
    });
  },

  badge(n) {
    (navigator as { setAppBadge?(n: number): Promise<void> }).setAppBadge?.(n)?.catch(() => {});
  },

  watch(fn) {
    watchers.add(fn);
    return () => void watchers.delete(fn);
  },

  async seen(table) {
    const r = await workerFor(false);
    for (const n of (await r?.getNotifications({ tag: notificationTag(table) })) ?? []) n.close();
  },
};
