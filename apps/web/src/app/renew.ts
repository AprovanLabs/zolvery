// Rereading what a long-lived page shows, without leaving it or losing its place.
import { useEffect, useRef, useSyncExternalStore } from 'react';

/** `back` when the player returns to the page, `pulled` when they ask for news. */
export type Renewal = 'back' | 'pulled';
type Work = (why: Renewal) => unknown;

/** How long a renewal is waited for. */
const PATIENCE = 9000;

const works = new Map<Work, boolean>();
const forgets = new Set<() => void>();
const watchers = new Set<() => void>();
let round = 0;
let failed = false;
let running: { why: Renewal; done: Promise<boolean> } | null = null;

const tell = () => {
  for (const w of watchers) w();
};
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};

/**
 * Has `work` run on every renewal. A rejection counts as a failure. A page
 * can be renewed only while something `main` to it is here.
 */
export function onRenew(work: Work, main = false) {
  works.set(work, main);
  return () => void works.delete(work);
}

/** Has `fn` drop a shared answer before each renewal. */
export const forgetOnRenew = (fn: () => void) => void forgets.add(fn);

/** `onRenew` while mounted. */
export function useRenew(work: Work, on = true, main = false) {
  const now = useRef(work);
  now.current = work;
  useEffect(() => (on ? onRenew((why) => now.current(why), main) : undefined), [on, main]);
}

/** Whether the page can be renewed in place. */
export const renewable = () => [...works.values()].some(Boolean);

/** Renews everything on the page. Resolves to whether all of it worked. */
export function renew(why: Renewal): Promise<boolean> {
  if (running && (running.why === 'pulled' || why === 'back')) return running.done;
  if (running) return running.done.then(() => renew(why));
  for (const f of forgets) f();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const all = Promise.allSettled([...works.keys()].map(async (w) => w(why))).then((r) =>
    r.every((x) => x.status === 'fulfilled'),
  );
  const late = new Promise<boolean>((done) => {
    timer = setTimeout(() => done(false), PATIENCE);
  });
  const done = Promise.race([all, late]).then((ok) => {
    clearTimeout(timer);
    running = null;
    round++;
    failed = why === 'pulled' && !ok;
    tell();
    return ok;
  });
  running = { why, done };
  return done;
}

/** Counts the renewals finished so far. */
export const useRound = () =>
  useSyncExternalStore(
    watch,
    () => round,
    () => 0,
  );

/** Whether the last renewal the player asked for failed. */
export const useRenewFailed = () =>
  useSyncExternalStore(
    watch,
    () => failed,
    () => false,
  );

export function forgetFailure() {
  failed = false;
  tell();
}
