// The viewer's rating of each game, shared by the prompt and the About section.
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  type Actor,
  can,
  type GameDetail,
  hasAccount,
  type MyRating,
  type Rating,
  type RatingAsk,
} from 'zolvery/platform';
import type { MatchHost } from 'zolvery/runtime';
import { track } from '../analytics/state';
import { api, explain, useSession } from '../app/api';
import type { MatchWatch } from '../app/features';
import { followPlay } from '../app/progress';
import { liveOf } from '../boards/live';
import { reported } from '../stats/watch';

const known = new Map<string, MyRating>();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const ratingPath = (slug: string) => `/games/${encodeURIComponent(slug)}/rating`;
const keyOf = (who: string, slug: string) => `${who} ${slug}`;
const rater = (actor: Actor, game: GameDetail) =>
  hasAccount(actor) && can(actor, 'game.rate', game) ? actor.id : null;

function keep(key: string, value: MyRating) {
  known.set(key, value);
  for (const l of listeners) l();
}

// Ratings go one at a time, so a quick second choice is kept and arrives last.
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;

async function loadRating(who: string, slug: string) {
  await queue;
  const got = await api<MyRating>(ratingPath(slug));
  if (!waiting) keep(keyOf(who, slug), got);
}

async function rate(who: string, slug: string, rating: Rating) {
  const key = keyOf(who, slug);
  keep(key, { can: true, rating });
  waiting++;
  // Ratings wait their turn behind the question that announced them.
  const sent = queue.then(() => api<MyRating>(ratingPath(slug), rating));
  queue = sent.catch(() => {});
  try {
    const got = await sent;
    if (waiting === 1) keep(key, got);
  } finally {
    waiting--;
  }
}

/** The viewer's rating, or null while unknown or when they can't rate. */
export function useRating(game: GameDetail, source: 'prompt' | 'about' = 'about') {
  const { actor } = useSession();
  const who = rater(actor, game);
  const key = who && keyOf(who, game.slug);
  const value = useSyncExternalStore(subscribe, () => (key ? known.get(key) : undefined));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (who) loadRating(who, game.slug).catch(() => {});
  }, [who, game.slug]);
  if (!who || !value) return null;
  return {
    ...value,
    error,
    give(rating: Rating) {
      setError(null);
      if (value.rating?.up !== rating.up)
        track('game rated', game, { rating: rating.up ? 'like' : 'dislike', source });
      rate(who, game.slug, rating).catch((e) => {
        setError(explain(e));
        loadRating(who, game.slug).catch(() => {});
      });
    },
  };
}

// ---- Asking after a match

/** When play of each match began and ended, as this page saw it. */
const spans = new WeakMap<MatchHost, { from?: number; to?: number }>();

/** Learns during a match whether its end will bring a question, so both appear together. */
export function watchRating(game: GameDetail, actor: Actor | undefined): MatchWatch | null {
  const who = actor && rater(actor, game);
  if (!who) return null;
  return {
    open(host) {
      if (host.get().result) return undefined;
      const span: { from?: number; to?: number } = {};
      spans.set(host, span);
      loadRating(who, game.slug).catch(() => {});
      const live = liveOf(host);
      // The server times its own matches from when they began.
      if (live) span.from = Date.now();
      return followPlay(host, (kind) => {
        if (kind === 'finish') span.to = Date.now();
        else span.from ??= Date.now();
      });
    },
  };
}

interface Asking {
  answer: Promise<boolean>;
  /** Whether the question shows. Undefined until known. */
  shown?: boolean;
  closed?: boolean;
}

// One question per match, however often its result is drawn.
const asks = new WeakMap<MatchHost, Asking>();

/** Slack for the time a start takes to reach the server. */
const SLACK_MS = 500;

function expected(host: MatchHost, key: string) {
  const least = known.get(key)?.ask;
  const span = spans.get(host);
  if (least === undefined || span?.from === undefined) return undefined;
  const live = liveOf(host);
  if (live?.guest || live?.device || live?.realtime) return undefined;
  const took = (span.to ?? Date.now()) - span.from;
  return least === 0 || took >= least + SLACK_MS ? true : undefined;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Asks once per match. `shown` is known at once when the answer was expected. */
export function asking(host: MatchHost, who: string, game: GameDetail): Asking {
  let a = asks.get(host);
  if (a) return a;
  const key = keyOf(who, game.slug);
  const shown = expected(host, key);
  const ask = () => api<RatingAsk>(`${ratingPath(game.slug)}/ask`, {}).then((r) => r.ask);
  const answer = reported().then(async () => {
    // The server may still be noting a match it ran.
    if (await ask()) return true;
    if (!shown || !liveOf(host)) return false;
    await pause(800);
    return ask();
  });
  const made: Asking = {
    shown,
    answer: answer
      .catch(() => false)
      .then(async (yes) => {
        if (!made.closed) made.shown = yes;
        if (yes) track('rating asked', game);
        if (yes || known.get(key)?.can === false || !known.has(key))
          await loadRating(who, game.slug).catch(() => {});
        return yes;
      }),
  };
  const was = known.get(key);
  if (shown && was) known.set(key, { can: true, rating: was.rating });
  queue = queue.then(() => answer).catch(() => {});
  asks.set(host, made);
  a = made;
  return a;
}

export function closeAsking(host: MatchHost, game: GameDetail, skipped: boolean) {
  const a = asks.get(host);
  if (!a || a.closed) return;
  a.closed = true;
  a.shown = false;
  if (!skipped) return;
  track('rating dismissed', game);
  void a.answer.then((yes) =>
    yes ? api(`${ratingPath(game.slug)}/dismiss`, {}).catch(() => {}) : undefined,
  );
}

const keys = new WeakMap<MatchHost, number>();
let lastKey = 0;
export function keyFor(host: MatchHost) {
  let k = keys.get(host);
  if (k === undefined) {
    k = ++lastKey;
    keys.set(host, k);
  }
  return k;
}
