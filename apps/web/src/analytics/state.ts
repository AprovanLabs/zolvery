// Starts and stops analytics as the visitor chooses.
import { useSyncExternalStore } from 'react';
import { type GameSummary, isPublic, type WebAnalytics } from 'zolvery/platform';
import { onRead } from '../app/api';
import { onCrash } from '../app/crash';
import type { Client } from './client';
import { type Choice, choose, erase, type Standing, standing, visitor } from './consent';

/** Whether each game seen is in the public catalog. */
const games = new Map<string, boolean>();
export function learn(path: string, data: unknown) {
  if (!/^\/games(\/[^/?]+)?$/.test(path) || !data) return;
  for (const g of (Array.isArray(data) ? data : [data]) as GameSummary[])
    if (typeof g?.slug === 'string') games.set(g.slug, isPublic(g));
}

let config: WebAnalytics | undefined;
let now: Standing | null = null;
let client: Client | undefined;
let loading = false;
/** True when this visitor had agreed before the page loaded. */
let returning = false;
let who: { id: string | null; signedIn: boolean } = { id: null, signedIn: false };
let waiting: ((c: Client) => void)[] = [];
const listeners = new Set<() => void>();

/** Runs `fn` with the client, soon if it is still loading. */
export function tell(fn: (c: Client) => void) {
  if (!now?.on) return;
  if (client) fn(client);
  else if (waiting.length < 20) waiting.push(fn);
}

/** Counts something a visitor did with a public game, if they take part. */
export function track(event: string, game: GameSummary, props: Record<string, string> = {}) {
  if (isPublic(game)) tell((c) => c.track(event, { ...props, game: game.slug }));
}

const idle = (fn: () => void) => {
  const later = () =>
    'requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn);
  if (document.readyState === 'complete') later();
  else addEventListener('load', later, { once: true });
};

function apply() {
  if (!config) return;
  const c = config;
  now = standing(c.consent, visitor());
  if (!now.on) {
    waiting = [];
    if (client) client.stop();
    erase();
  } else if (client) {
    client.visitor(who.signedIn, false);
    client.resume();
  } else if (!loading) {
    loading = true;
    idle(() =>
      import('./client')
        .then((m) => {
          loading = false;
          if (!now?.on) return;
          client = m.start(c, games, learn, returning);
          client.visitor(who.signedIn, false);
          for (const fn of waiting) fn(client);
          waiting = [];
        })
        .catch(() => {
          // Often an ad blocker.
          loading = false;
          waiting = [];
        }),
    );
  }
  for (const l of listeners) l();
}

/** Begins listening. Call before the first read of the API. */
export function listen() {
  onRead(learn);
  onCrash((e) => tell((c) => c.fail(e, { source: 'page' })));
  // A choice made in another tab.
  addEventListener('storage', (e) => {
    if (e.key === null || e.key === 'zolvery.analytics') apply();
  });
}

export function begin(c: WebAnalytics, id: string | null, signedIn: boolean) {
  const left = !!who.id && who.id !== id;
  who = { id, signedIn };
  if (config) client?.visitor(signedIn, left);
  else {
    config = c;
    returning = standing(c.consent, visitor()).on;
    apply();
  }
}

export function decide(c: Choice) {
  choose(c);
  apply();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Where this visitor stands, or null while analytics is unavailable here. */
export const useStanding = () =>
  useSyncExternalStore(
    subscribe,
    () => now,
    () => null,
  );
