// Small lookups kept in memory. One server owns the database, so this stays right
// as long as every write calls `forget`.
import { cache } from '../core/shared';
import { inTransaction, type Store } from '../core/store';

/** Splits `items` into lists of at most `size`. */
export function parts<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Keys asked for in one statement. */
const EACH = 1000;

/**
 * Remembers what `load` reads for at most `max` keys. Keys `load` leaves out
 * read as `none`. Inside a transaction every read goes to the database, so it
 * sees that transaction's own writes.
 */
export function memo<V>(
  store: Store,
  max: number,
  load: (keys: string[]) => Promise<Map<string, V>>,
  none: V,
) {
  const kept = cache<string, V>(max);
  let epoch = 0;
  const read = async (keys: string[]) => {
    const out = new Map<string, V>();
    for (const part of parts(keys, EACH)) for (const [k, v] of await load(part)) out.set(k, v);
    return out;
  };
  const many = async (keys: readonly string[]): Promise<Map<string, V>> => {
    const out = new Map<string, V>();
    const missing: string[] = [];
    const inside = inTransaction(store);
    for (const k of new Set(keys)) {
      if (!inside && kept.has(k)) out.set(k, kept.get(k)!);
      else missing.push(k);
    }
    if (!missing.length) return out;
    const before = epoch;
    const found = await read(missing);
    for (const k of missing) {
      const v = found.has(k) ? found.get(k)! : none;
      out.set(k, v);
      // A write committed meanwhile may have outdated this.
      if (!inside && before === epoch) kept.set(k, v);
    }
    return out;
  };
  return {
    many,
    get: async (k: string): Promise<V> => (await many([k])).get(k)!,
    /** Drops everything once the current transaction commits. */
    forget: () =>
      store.afterCommit(() => {
        epoch++;
        kept.clear();
      }),
  };
}
