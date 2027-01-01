// Unsent drafts inside a frame, which the host keeps across a reload.
import type { Json } from '../api';
import { type Draft, draftsOf, putDraft, readDraft } from '../runtime/drafts';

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

/** Takes in the drafts the host kept. Only the first copy counts, since this frame's own is newer. */
export function receiveDrafts(given: unknown, keep: NonNullable<typeof send>) {
  if (!given || send) return;
  held = draftsOf(given);
  send = keep;
  if (typeof addEventListener === 'function') {
    addEventListener('pagehide', flush);
    addEventListener('visibilitychange', flush);
  }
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
