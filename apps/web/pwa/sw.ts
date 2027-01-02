// Entry of /sw.js. The build fills in BUILD.
import { alertPath, pathOf, shown, windowFor } from './push';
import type { Build, FrameStored, Opened, Reach, Stale, StoreFrame } from './shared';
import { createWorker } from './worker';

declare const BUILD: Build;

interface Client {
  url: string;
  postMessage(m: unknown): void;
  focus(): Promise<unknown>;
}
interface Extendable extends Event {
  waitUntil(p: Promise<unknown>): void;
}
const sw = self as unknown as {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
    matchAll(o: { type: 'window'; includeUncontrolled: boolean }): Promise<Client[]>;
    openWindow(url: string): Promise<unknown>;
  };
  registration: { showNotification(title: string, o: object): Promise<void> };
  navigator: { setAppBadge?(n: number): Promise<void> };
  addEventListener(
    type: 'push',
    fn: (e: Extendable & { data: { json(): unknown } | null }) => void,
  ): void;
  addEventListener(
    type: 'notificationclick',
    fn: (
      e: Extendable & { notification: { data?: { path?: string; web?: boolean }; close(): void } },
    ) => void,
  ): void;
  addEventListener(type: 'install' | 'activate', fn: (e: Extendable) => void): void;
  addEventListener(
    type: 'fetch',
    fn: (e: Event & { request: Request; respondWith(r: Promise<Response>): void }) => void,
  ): void;
  addEventListener(
    type: 'message',
    fn: (e: Extendable & { data: any; ports: MessagePort[] }) => void,
  ): void;
};

async function tell(m: Reach | Stale) {
  for (const c of await sw.clients.matchAll({ type: 'window', includeUncontrolled: false }))
    c.postMessage(m);
}

const worker = createWorker({
  build: BUILD,
  origin: sw.location.origin,
  caches,
  fetch: (input, init) => fetch(input, init),
  activate: () => sw.skipWaiting(),
  reach: (offline) => tell({ type: 'reach', offline }),
  stale: (slug) => tell({ type: 'stale', slug }),
});

sw.addEventListener('install', (e) => e.waitUntil(worker.install()));
sw.addEventListener('activate', (e) =>
  e.waitUntil(worker.activate().then(() => sw.clients.claim())),
);
sw.addEventListener('fetch', (e) => {
  const res = worker.handle(e.request);
  if (res) e.respondWith(res);
});
/** The page may close before it answers. */
const STORE_MS = 20_000;

const framesOf = (port: MessagePort) => (src: string) =>
  new Promise<FrameStored>((done) => {
    const end = (out: FrameStored) => {
      clearTimeout(timer);
      port.onmessage = null;
      done(out);
    };
    const timer = setTimeout(() => end({ error: 'unreachable' }), STORE_MS);
    port.onmessage = (e) => end(e.data);
    port.postMessage({ store: src } satisfies StoreFrame);
  });

sw.addEventListener('message', (e) => {
  const port = e.ports[0];
  if (port && e.data)
    e.waitUntil(worker.answer(e.data, framesOf(port)).then((a) => port.postMessage(a)));
});

sw.addEventListener('push', (e) => {
  let raw: unknown = null;
  try {
    raw = e.data?.json();
  } catch {}
  const n = shown(raw, sw.location.origin);
  e.waitUntil(
    Promise.all([
      sw.registration.showNotification(n.title, n.options),
      n.count === null ? null : sw.navigator.setAppBadge?.(n.count).catch(() => {}),
    ]),
  );
});

async function open(path: string, web: boolean) {
  const all = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const { client, move } = windowFor(all, path);
  if (client) {
    try {
      await client.focus();
      if (move) client.postMessage({ type: 'open', path } satisfies Opened);
      return;
    } catch {}
  }
  // The Android app claims marked addresses, and this page may be the website's alone.
  await sw.clients.openWindow(alertPath(path, !web));
}
sw.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    open(pathOf(e.notification.data?.path, sw.location.origin), e.notification.data?.web === true),
  );
});
