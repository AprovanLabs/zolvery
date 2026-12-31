// Data files a view asks its host for.
import { useEffect, useSyncExternalStore } from 'react';
import { BRIDGE_NAMESPACE } from '../runtime/bridge';
import { BRIDGE_DATA } from '../runtime/data';
import { Button } from '../ui/base';

/** Files kept in one frame. */
const KEPT = 32;
/** Calls at once, below what a frame allows. */
const AT_ONCE = 4;

type Entry = { value: unknown } | { failed: true } | { waiting: true };
const entries = new Map<string, Entry>();
const users = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

const changed = () => {
  version++;
  for (const l of listeners) l();
};
const listen = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const useVersion = () =>
  useSyncExternalStore(
    listen,
    () => version,
    () => version,
  );

let busy = 0;
const queue: (() => void)[] = [];
async function ask(key: string): Promise<unknown> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => queue.push(go));
  else busy++;
  try {
    const tools = (globalThis as { tools?: any }).tools;
    const out = await tools[BRIDGE_NAMESPACE][BRIDGE_DATA]({ key });
    if (out?.ok !== true) throw new Error(out?.reason ?? 'No data');
    return out.data;
  } finally {
    const next = queue.shift();
    if (next) next();
    else busy--;
  }
}

function load(key: string) {
  const had = entries.get(key);
  if (had && !('failed' in had)) return;
  entries.set(key, { waiting: true });
  for (const [k, e] of entries) {
    if (entries.size <= KEPT) break;
    if (!users.has(k) && !('waiting' in e)) entries.delete(k);
  }
  ask(key).then(
    (value) => {
      entries.set(key, { value });
      changed();
    },
    () => {
      entries.set(key, { failed: true });
      changed();
    },
  );
}

const failed = () =>
  [...users.keys()].filter((k) => {
    const e = entries.get(k);
    return !!e && 'failed' in e;
  });

/**
 * Loads one of the game's data files, such as `maps/europe`. Null while it
 * loads, or when `key` is null. The kit offers to try again if loading fails.
 */
export function useData<T = any>(key: string | null | undefined): T | null {
  useVersion();
  useEffect(() => {
    if (!key) return;
    users.set(key, (users.get(key) ?? 0) + 1);
    load(key);
    changed();
    return () => {
      const n = (users.get(key) ?? 1) - 1;
      if (n > 0) users.set(key, n);
      else users.delete(key);
      changed();
    };
  }, [key]);
  const e = key ? entries.get(key) : undefined;
  return e && 'value' in e ? (e.value as T) : null;
}

/** Offers to load again what failed. */
export function DataStatus() {
  useVersion();
  const lost = failed();
  if (!lost.length) return null;
  return (
    <div className="z-run" role="alert">
      <span>Part of this game couldn't load.</span>
      <Button
        primary
        onClick={() => {
          for (const k of lost) load(k);
          changed();
        }}
      >
        Try again
      </Button>
    </div>
  );
}
