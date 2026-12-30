// The page's side of the service worker and installation.
import { useSyncExternalStore } from 'react';
import type { Answer, Ask, Reach, SavedGame } from './shared';

const BUILD =
  typeof document === 'undefined'
    ? null
    : (document.querySelector<HTMLMetaElement>('meta[name="zolvery-build"]')?.content ?? null);
const CHECK_MS = 30 * 60_000;

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

export interface PwaState {
  /** True once a worker can store games. */
  ready: boolean;
  games: SavedGame[];
  /** A newer build is available. */
  update: boolean;
  install: 'prompt' | 'ios' | null;
}

let state: PwaState = { ready: false, games: [], update: false, install: null };
const listeners = new Set<() => void>();
const set = (next: Partial<PwaState>) => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};
export const usePwa = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

function ask(worker: ServiceWorker, m: Ask): Promise<Answer> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => resolve({ ok: false, error: 'That took too long.' }), 30_000);
    port1.onmessage = (e) => {
      clearTimeout(timer);
      port1.close();
      resolve(e.data);
    };
    worker.postMessage(m, [port2]);
  });
}

let registration: ServiceWorkerRegistration | undefined;
let reloading = false;
let prompt: InstallPrompt | null = null;
const reachers = new Set<(offline: boolean) => void>();

/** Calls `fn` when the worker starts or stops answering from this device. */
export function onReach(fn: (offline: boolean) => void) {
  reachers.add(fn);
  return () => void reachers.delete(fn);
}

/** Changes the offline library. Throws with words for the player. */
export async function library(m: Ask) {
  const worker = registration?.active;
  if (!worker) throw new Error("Offline play isn't available in this browser.");
  const a = await ask(worker, m);
  if (!a.ok) throw new Error(a.error);
  set({ games: a.games, ready: true });
  return a.games;
}

const quietly = (m: Ask) => library(m).catch(() => {});

/** Remembers a game just played, for offline play. */
export function keepRecent(slug: string) {
  if (!started) return;
  navigator.serviceWorker.ready.then((r) => {
    registration ??= r;
    return quietly({ type: 'save', slug });
  });
}

/** Lets the library drop a stored copy of a game that no longer allows local play. */
export async function recheck(slug: string) {
  if (await storedGame(slug)) keepRecent(slug);
}

/** The stored copy of a game, if it can be played offline. */
export async function storedGame(slug: string) {
  if (!started) return null;
  return (await quietly({ type: 'list' }))?.find((g) => g.game.slug === slug)?.game ?? null;
}

export const syncLibrary = () => quietly({ type: 'sync' });

function reload() {
  if (reloading) return;
  reloading = true;
  location.reload();
}

/** Moves this page to the newer build. */
export function applyUpdate() {
  const next = registration?.waiting;
  if (!next) return reload();
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
  setTimeout(reload, 3000);
  void ask(next, { type: 'activate' });
}

async function found(next: ServiceWorker) {
  const a = await ask(next, { type: 'build' });
  // Pages load from the network first, so this one may already run the new build.
  if (a.ok && a.build === BUILD) void ask(next, { type: 'activate' });
  else set({ update: true });
}

async function controlled() {
  const worker = navigator.serviceWorker.controller;
  if (!worker || reloading) return;
  const a = await ask(worker, { type: 'build' });
  // Another tab moved on. This one waits for its player.
  if (a.ok) set({ update: a.build !== BUILD });
  void quietly({ type: 'list' });
}

async function register() {
  const sw = navigator.serviceWorker;
  sw.addEventListener('message', (e: MessageEvent<Reach>) => {
    if (e.data?.type === 'reach') for (const fn of reachers) fn(e.data.offline);
  });
  sw.addEventListener('controllerchange', () => void controlled());
  const r = await sw.register('/sw.js', { updateViaCache: 'none' });
  registration = r;
  const watch = (w: ServiceWorker | null) =>
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && r.active && r.waiting === w) void found(w);
    });
  if (r.waiting && r.active) void found(r.waiting);
  watch(r.installing);
  r.addEventListener('updatefound', () => watch(r.installing));
  await sw.ready;
  await quietly({ type: 'list' });
  void syncLibrary();

  let checked = Date.now();
  const check = () => {
    if (document.visibilityState !== 'visible' || Date.now() - checked < 60_000) return;
    checked = Date.now();
    r.update().catch(() => {});
  };
  document.addEventListener('visibilitychange', check);
  setInterval(check, CHECK_MS);
}

export const installed = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true ||
  document.referrer.startsWith('android-app://');

export async function install() {
  const p = prompt;
  if (!p) return;
  prompt = null;
  set({ install: null });
  await p.prompt();
}

let started = false;

export function start() {
  if (started || !BUILD || !('serviceWorker' in navigator)) return;
  if (window.top !== window || location.pathname.startsWith('/embed/')) return;
  started = true;
  if (!installed()) {
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      prompt = e as InstallPrompt;
      set({ install: 'prompt' });
    });
    addEventListener('appinstalled', () => set({ install: null }));
    const ios =
      /iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios) set({ install: 'ios' });
  }
  register().catch(() => {});
}
