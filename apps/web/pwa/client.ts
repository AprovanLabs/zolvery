// The page's side of the service worker and installation.
import { useSyncExternalStore } from 'react';
import type { Actor } from 'zolvery/platform';
import { bridge } from '../src/app/bridge';
import { cacheFailure, frameCache } from '../src/app/frames';
import { installed, offersHere } from '../src/app/shell';
import { noteAccess, offlineLock } from './access';
import {
  type Answer,
  type Ask,
  type FrameStored,
  frameOriginOf,
  type Opened,
  type Reach,
  type SavedGame,
  type Stale,
  type StoreFrame,
} from './shared';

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
  /** The plan offline play comes with, while this player lacks it. Stored games stay put. */
  locked: string | null;
}

let state: PwaState = {
  ready: false,
  games: [],
  update: false,
  install: null,
  locked: offlineLock(),
};
let held: SavedGame[] = [];

/** Follows the session of a page that is online. */
export function followAccess(actor: Actor) {
  const locked = noteAccess(actor);
  if (locked !== state.locked) set({ locked, games: locked ? [] : held });
}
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

async function storeFrame(src: string): Promise<FrameStored> {
  const cache = frameCache(frameOriginOf(src));
  if (!cache) return { error: 'unreachable' };
  try {
    return { bytes: (await cache.save(src)).bytes };
  } catch (e) {
    return { error: cacheFailure(e) ?? 'unreachable' };
  }
}

function ask(worker: ServiceWorker, m: Ask): Promise<Answer> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const late = () =>
      setTimeout(() => resolve({ ok: false, error: 'That took too long.' }), 30_000);
    let timer = late();
    port1.onmessage = (e: MessageEvent<Answer | StoreFrame>) => {
      clearTimeout(timer);
      if ('store' in e.data) {
        void storeFrame(e.data.store).then((out) => {
          timer = late();
          port1.postMessage(out);
        });
        return;
      }
      port1.close();
      resolve(e.data);
    };
    worker.postMessage(m, [port2]);
  });
}

/** One change at a time across tabs, so tidying never removes a frame being saved. */
const alone = <T>(work: () => Promise<T>): Promise<T> =>
  navigator.locks ? (navigator.locks.request('zolvery-library', work) as Promise<T>) : work();

const framesIn = (games: SavedGame[], origin: string) =>
  games.map((g) => g.game.frame).filter((src) => frameOriginOf(src) === origin);

/**
 * The worker to change the library with. An earlier one may still run while
 * this build's installs, and would drop games whose frames it can't store.
 */
async function current(worker: ServiceWorker): Promise<ServiceWorker | null> {
  const r = registration;
  if (!r) return worker;
  worker = r.active ?? worker;
  const a = await ask(worker, { type: 'build' });
  if (!a.ok || a.build === BUILD) return worker;
  await r.update().catch(() => {});
  const next = r.waiting ?? r.installing;
  if (next) {
    const b = await ask(next, { type: 'build' });
    if (b.ok && b.build === BUILD) {
      void ask(next, { type: 'activate' });
      await new Promise<void>((done) => {
        const t = setTimeout(done, 10_000);
        const check = () => {
          if (next.state !== 'activated' && next.state !== 'redundant') return;
          clearTimeout(t);
          done();
        };
        next.addEventListener('statechange', check);
        check();
      });
    }
  }
  const now = r.active ?? worker;
  const c = await ask(now, { type: 'build' });
  // Workers from before the frame cache don't report a frame origin.
  return c.ok && c.frameOrigin === undefined ? null : now;
}

/** Changes the library and keeps the frames on their own origin in step. */
const change = (active: ServiceWorker, m: Ask) =>
  alone(async (): Promise<Answer> => {
    const worker = await current(active);
    if (!worker) return { ok: false, error: 'Zolvery is updating. Try again in a moment.' };
    const before = await ask(worker, { type: 'list' });
    if (!before.ok) return before;
    const was = before.games.length ? frameCache(before.frameOrigin) : null;
    if (m.type === 'sync' && was) {
      const held = await was.list().catch(() => null);
      if (held) m = { type: 'sync', held: held.map((f) => f.src) };
    }
    const a = await ask(worker, m);
    if (!a.ok) return a;
    const cache = frameCache(a.frameOrigin);
    if (cache && (a.games.length || was))
      await cache.prune(framesIn(a.games, cache.origin)).catch(() => {});
    return a;
  });

let registration: ServiceWorkerRegistration | undefined;
let reloading = false;
let prompt: InstallPrompt | null = null;
const reachers = new Set<(offline: boolean) => void>();

/** Calls `fn` when the worker starts or stops answering from this device. */
export function onReach(fn: (offline: boolean) => void) {
  reachers.add(fn);
  return () => void reachers.delete(fn);
}

const openers = new Set<(path: string) => void>();
/** Calls `fn` when a tapped notification leads this page elsewhere. */
export function onOpened(fn: (path: string) => void) {
  openers.add(fn);
  return () => void openers.delete(fn);
}

/** Whether this page uses a service worker. */
export const serving = () => started;

/**
 * The worker's registration, or null when none starts. `fresh` first replaces
 * a worker from before notifications.
 */
export async function workerFor(fresh: boolean): Promise<ServiceWorkerRegistration | null> {
  if (!started) return null;
  const r = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((done) => setTimeout(done, 10_000, null)),
  ]);
  if (!r?.active) return null;
  registration ??= r;
  if (fresh) {
    let a = await ask(r.active, { type: 'build' });
    if (a.ok && !a.push) {
      await current(r.active);
      if (r.active) a = await ask(r.active, { type: 'build' });
    }
    if (!a.ok || !a.push) return null;
  }
  return r;
}

/** Changes the offline library. Throws with words for the player. */
export async function library(m: Ask) {
  const worker = registration?.active;
  if (!worker) throw new Error("Offline play isn't available in this browser.");
  const a = await (m.type === 'list' ? ask(worker, m) : change(worker, m));
  if (!a.ok) throw new Error(a.error);
  // The browser shares this library with the Android app.
  held = a.games.filter((g) => offersHere(g.game));
  const games = state.locked ? [] : held;
  set({ games, ready: true });
  return games;
}

const quietly = (m: Ask) => library(m).catch(() => {});

/** Remembers a game just played, for offline play. */
export function keepRecent(slug: string) {
  if (!started || state.locked) return;
  navigator.serviceWorker.ready.then((r) => {
    registration ??= r;
    return quietly({ type: 'save', slug });
  });
}

/** Lets the library drop a stored copy of a game that was withdrawn or no longer allows local play. */
export async function recheck(slug: string) {
  if (await storedGame(slug)) keepRecent(slug);
}

/** The stored copy of a game, if it can be played offline. */
export async function storedGame(slug: string) {
  if (!started) return null;
  return (await quietly({ type: 'list' }))?.find((g) => g.game.slug === slug)?.game ?? null;
}

let synced = 0;
export const syncLibrary = () => {
  synced = Date.now();
  return quietly({ type: 'sync' });
};

/** Syncs again unless that happened within `ms`. */
export function resyncLibrary(ms = 60_000) {
  if (state.games.length && Date.now() - synced >= ms) void syncLibrary();
}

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
  sw.addEventListener('message', (e: MessageEvent<Reach | Opened | Stale>) => {
    if (e.data?.type === 'reach') for (const fn of reachers) fn(e.data.offline);
    if (e.data?.type === 'stale') {
      if (e.data.slug) void recheck(e.data.slug);
      else resyncLibrary();
    }
    if (e.data?.type === 'open') for (const fn of openers) fn(e.data.path);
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
    // A tab left open drops withdrawn games too.
    resyncLibrary(CHECK_MS / 2);
  };
  document.addEventListener('visibilitychange', check);
  setInterval(check, CHECK_MS);
}

export { installed };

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
  // A native app handles being offline itself.
  if (bridge) return;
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
