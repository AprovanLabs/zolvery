// Keeps a game's dealt days in place when its generator runs again, so fixing
// or replacing one item leaves every other day as it was.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The days a game deals now, in rotation order. */
export function readDealt<T>(slug: string): T[][] {
  const dir = resolve('games', slug, 'data', 'days');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')));
}

/**
 * Puts each item back where it was dealt. A place whose item is gone takes a
 * new item, preferring one `like` the old. Returns null when there is nothing
 * to keep or the number of days would change.
 */
export function keepPlaces<T, O = T>(
  before: O[][],
  items: T[],
  key: (t: T | O) => string,
  like: (old: O, t: T) => boolean = () => false,
): T[][] | null {
  const size = before[0]?.length ?? 0;
  if (!size || Math.floor(items.length / size) !== before.length) return null;
  const left = new Map(items.map((t) => [key(t), t]));
  const days = before.map((d) =>
    d.map((o) => {
      const t = left.get(key(o));
      left.delete(key(o));
      return t;
    }),
  );
  const spare = [...left.values()];
  // Alike replacements first, so a poor fit doesn't take one.
  for (const strict of [true, false])
    days.forEach((d, i) => {
      d.forEach((t, j) => {
        if (t !== undefined) return;
        const at = strict ? spare.findIndex((s) => like(before[i][j], s)) : 0;
        if (at >= 0) d[j] = spare.splice(at, 1)[0];
      });
    });
  return days as T[][];
}
