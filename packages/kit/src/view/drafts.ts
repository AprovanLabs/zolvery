// Unsent drafts inside a frame, which the host keeps across a reload.
import type { Json } from '../api';
import { type Draft, draftsOf, putDraft, RECAP, readDraft } from '../runtime/drafts';

/** Least milliseconds between changes sent to the host. */
const GAP = 150;

let held: Draft[] = [];
let send: ((change: { name: string; key: string | number; value: Json }) => void) | null = null;
const waiting = new Set<string>();
let last = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function flush() {
  clearTimeout(timer);
  timer = undefined;
  last = Date.now();
  for (const name of waiting) {
    const d = held.find((x) => x.name === name);
    send?.(d ?? { name, key: '', value: null });
  }
  waiting.clear();
}

/** Named drafts made before the host kept any, in case it begins to. */
let early: Draft[] = [];
/** The revision of each draft changed from outside this frame. */
const outside = new Map<string, number>();
const watchers = new Set<() => void>();

/** Takes in drafts changed outside this frame, as by voice. */
function follow(given: unknown) {
  if (!Array.isArray(given)) return;
  let any = false;
  for (const g of given) {
    const n = g?.sent;
    if (typeof n !== 'number') continue;
    const d = readDraft(g);
    if (!d || (outside.get(d.name) ?? 0) >= n) continue;
    outside.set(d.name, n);
    waiting.delete(d.name);
    held = putDraft(held, d.name, d);
    any = true;
  }
  if (any)
    queueMicrotask(() => {
      for (const w of watchers) w();
    });
}

/**
 * Takes in the drafts the host kept. Only the first copy counts in full, since
 * this frame's own is newer. Later copies bring what changed outside it.
 */
export function receiveDrafts(given: unknown, keep: NonNullable<typeof send>) {
  if (!given) return;
  if (send) return follow(given);
  held = draftsOf(given);
  send = keep;
  for (const d of early) {
    held = putDraft(held, d.name, d);
    changed(d.name);
  }
  early = [];
  follow(given);
  if (typeof addEventListener === 'function') {
    addEventListener('pagehide', flush);
    addEventListener('visibilitychange', flush);
  }
}

/** Remembers a draft the host doesn't keep yet. */
export function noteDraft(name: string, key: string | number, value: unknown) {
  early = putDraft(early, name, readDraft({ name, key, value }));
}

let offer: ((change: { name: string; key: string | number; value: Json }) => void) | null = null;

/** Lets a frame offer a recap before the host keeps drafts. */
export function offerRecaps(to: NonNullable<typeof send>) {
  offer = to;
}

/** Tells the host of a recap held on screen, or with null that none is. */
export function tellRecap(key: string | number, value: Json | null) {
  if (send) return keepDraft(RECAP, key, value);
  const was = early.some((d) => d.name === RECAP);
  noteDraft(RECAP, key, value);
  if (value !== null || was) offer?.({ name: RECAP, key, value });
}

/** How often the draft under `name` changed from outside this frame. */
export const draftTurn = (name: string) => outside.get(name) ?? 0;

export function watchDrafts(fn: () => void) {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}

/** Whether this frame's drafts outlive a reload. */
export const keepsDrafts = () => send !== null;

/** The draft kept under `name` for `key`, if any. */
export function keptDraft(name: string, key: string | number): Json | undefined {
  const d = held.find((x) => x.name === name);
  return d && d.key === key ? d.value : undefined;
}

function changed(name: string) {
  waiting.add(name);
  const wait = GAP - (Date.now() - last);
  if (wait <= 0) flush();
  else timer ??= setTimeout(flush, wait);
}

/** Keeps a draft. Null, undefined, and anything too large to keep drop the one before. */
export function keepDraft(name: string, key: string | number, value: unknown) {
  if (!send) return;
  const d = readDraft({ name, key, value });
  if (!d && !held.some((x) => x.name === name)) return;
  held = putDraft(held, name, d);
  changed(name);
}

/** Drops the draft kept under `name` for `key`, leaving one for another key alone. */
export function dropDraft(name: string, key: string | number) {
  if (keptDraft(name, key) !== undefined) keepDraft(name, key, null);
}
