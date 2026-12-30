// Entry of /sw.js. The build fills in BUILD.
import type { Build, Reach } from './shared';
import { createWorker } from './worker';

declare const BUILD: Build;

interface Client {
  postMessage(m: unknown): void;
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
  };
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

const worker = createWorker({
  build: BUILD,
  origin: sw.location.origin,
  caches,
  fetch: (input, init) => fetch(input, init),
  activate: () => sw.skipWaiting(),
  async reach(offline) {
    const m: Reach = { type: 'reach', offline };
    for (const c of await sw.clients.matchAll({ type: 'window', includeUncontrolled: false }))
      c.postMessage(m);
  },
});

sw.addEventListener('install', (e) => e.waitUntil(worker.install()));
sw.addEventListener('activate', (e) =>
  e.waitUntil(worker.activate().then(() => sw.clients.claim())),
);
sw.addEventListener('fetch', (e) => {
  const res = worker.handle(e.request);
  if (res) e.respondWith(res);
});
sw.addEventListener('message', (e) => {
  const port = e.ports[0];
  if (port && e.data) e.waitUntil(worker.answer(e.data).then((a) => port.postMessage(a)));
});
