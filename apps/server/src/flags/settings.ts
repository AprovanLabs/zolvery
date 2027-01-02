// Remote settings, read beside flags and kept in the same table.
import type { ConfigStatus } from 'zolvery/platform';
import type { Store } from '../core/store';
import type { ConfigInfo, Configured } from './contract';
import type { Setting } from './source';

type Read = (raw: unknown) => { value: unknown } | { refused: string };

interface Owned {
  fallback: unknown;
  read: Read;
  value: unknown;
  watchers: Set<(v: unknown) => void>;
}

const text = (v: unknown) => JSON.stringify(v);

export function createSettings({
  store,
  list,
  kept,
  later,
}: {
  store: Store;
  list: Record<string, ConfigInfo>;
  /** Whether accepted values are saved. */
  kept: boolean;
  later: (work: () => Promise<unknown>) => void;
}) {
  /** Accepted raw values. */
  const held = new Map<string, unknown>();
  const refused = new Map<string, string>();
  const owned = new Map<string, Owned>();
  const names = Object.keys(list);

  const report = (name: string, why: string) => {
    if (refused.get(name) !== why) console.warn(`Flags: ${name} keeps its setting. ${why}`);
    refused.set(name, why);
  };
  const check = (o: Owned, raw: unknown) => {
    try {
      return o.read(raw);
    } catch (e) {
      console.error(e);
      return { refused: "This setting couldn't be checked." };
    }
  };
  const save = (name: string) => {
    if (!kept) return;
    const raw = held.get(name);
    later(() =>
      raw === undefined
        ? store.run('DELETE FROM flag_rules WHERE name = ?', name)
        : store.run(
            `INSERT INTO flag_rules (name, rule) VALUES (?, ?)
             ON CONFLICT (name) DO UPDATE SET rule = excluded.rule`,
            name,
            text({ setting: raw }),
          ),
    );
  };

  function consider(name: string, asked: Setting | undefined) {
    const o = owned.get(name);
    if (!o) return;
    let next = o.fallback;
    if (asked) {
      if ('refused' in asked) return report(name, asked.refused);
      const r = check(o, asked.value);
      if ('refused' in r) return report(name, r.refused);
      next = r.value;
    }
    refused.delete(name);
    if (text(held.get(name)) === text(asked?.value)) return;
    if (asked) held.set(name, asked.value);
    else held.delete(name);
    save(name);
    console.log(`Flags: ${name} ${asked ? 'changed' : 'is back to its defaults'}`);
    o.value = next;
    for (const fn of o.watchers)
      try {
        fn(next);
      } catch (e) {
        console.error(e);
      }
  }

  return {
    names,
    knows: (name: string) => names.includes(name),
    /** Takes a value saved earlier, or one set for development. */
    restore(name: string, raw: unknown) {
      if (names.includes(name)) held.set(name, raw);
    },
    consider,
    configure<T>(
      name: string,
      fallback: T,
      read: (raw: unknown) => { value: T } | { refused: string },
    ): Configured<T> {
      if (!names.includes(name)) throw new Error(`No setting ${name}`);
      if (owned.has(name)) throw new Error(`Setting ${name} already has an owner`);
      const o: Owned = { fallback, read, value: fallback, watchers: new Set() };
      owned.set(name, o);
      if (held.has(name)) {
        const r = check(o, held.get(name));
        if ('refused' in r) {
          held.delete(name);
          report(name, r.refused);
        } else o.value = r.value;
      }
      return {
        get: () => o.value as T,
        onChange(fn) {
          const w = fn as (v: unknown) => void;
          o.watchers.add(w);
          return () => void o.watchers.delete(w);
        },
      };
    },
    status: (): ConfigStatus[] =>
      names
        .filter((n) => owned.has(n))
        .map((name) => {
          const why = refused.get(name);
          return {
            name,
            ...list[name],
            value: held.get(name) ?? null,
            ...(why ? { refused: why } : {}),
          };
        }),
  };
}
