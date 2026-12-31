// Notifications in a browser, through web push and the service worker.
import { type NotificationState, notificationTag, type Subscribe } from 'zolvery/platform';
import { api } from '../src/app/api';
import type { Alerts, AlertsState } from '../src/app/host';
import { forget, recall, remember } from '../src/app/memory';
import { serving, workerFor } from './client';

const ON = 'alerts.on';
const FAILED = "Couldn't turn on notifications. Try again.";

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

async function drop(r: ServiceWorkerRegistration, s: PushSubscription | null) {
  forget(ON);
  await s?.unsubscribe().catch(() => {});
  for (const n of await r.getNotifications().catch(() => [])) n.close();
  await (navigator as { clearAppBadge?(): Promise<void> }).clearAppBadge?.().catch(() => {});
}

export const webAlerts: Alerts = {
  known: () => recall<boolean>(ON) === true,

  async state(): Promise<AlertsState> {
    if (!serving()) return 'none';
    if (!pushes()) return iosBrowser() ? 'install' : 'none';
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
      return 'on';
    }
    // One side forgot the other, as when a session ends.
    if (now.on) await api('/notifications/off', {});
    if (s || recall(ON)) await drop(r, s);
    return 'off';
  },

  async enable() {
    // Browsers ask only straight after a tap, so this comes first.
    const allowed = await Notification.requestPermission();
    if (allowed !== 'granted') return false;
    const { key } = await api<NotificationState>('/notifications');
    const r = await workerFor(true);
    if (!r) throw new Error('Zolvery is updating. Try again in a moment.');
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
    return true;
  },

  async disable() {
    await api('/notifications/off', {});
    const r = await workerFor(false);
    if (r) await drop(r, await r.pushManager.getSubscription());
    forget(ON);
  },

  async forget() {
    if (!serving() || !pushes()) return;
    const r = await workerFor(false);
    if (r) await drop(r, await r.pushManager.getSubscription());
  },

  badge(n) {
    (navigator as { setAppBadge?(n: number): Promise<void> }).setAppBadge?.(n)?.catch(() => {});
  },

  async seen(table) {
    const r = await workerFor(false);
    for (const n of (await r?.getNotifications({ tag: notificationTag(table) })) ?? []) n.close();
  },
};
