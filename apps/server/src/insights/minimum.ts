// The fewest players any figure about a game, group, or plan may rest on.
// Every report asks here. See "Small groups" in README.md.
import type { Traits } from 'zolvery/platform';

/** Stands for counts across all of Zolvery, which are sent whatever their size. */
export const EVERYONE = 'everyone';
/** How many players are behind some figures, or `EVERYONE`. */
export type Behind = number | typeof EVERYONE;

export interface Group<T> {
  key: string;
  about: Traits;
  list: T[];
  /** Players behind it. */
  players: number;
}

export type Minimum = ReturnType<typeof minimum>;

export function minimum(least: number) {
  const enough = (behind: Behind) => behind === EVERYONE || behind >= least;
  return {
    least,
    enough,
    /** `figures` when enough players are behind them, otherwise `otherwise`. */
    only<F extends object, O extends object = Record<string, never>>(
      behind: Behind,
      figures: F | (() => F),
      otherwise: O = {} as O,
    ): F | O {
      if (!enough(behind)) return otherwise;
      return typeof figures === 'function' ? figures() : figures;
    },
    /**
     * Splits `list` into groups with enough players, largest first. What is in a group
     * too small under the first labels tries the next, broader ones. `rest` fits nowhere.
     * Groups past `most` count as too small.
     */
    split<T>(
      list: readonly T[],
      levels: readonly ((t: T) => Traits | undefined)[],
      who: (t: T) => Iterable<string>,
      most = Number.POSITIVE_INFINITY,
    ): { groups: Group<T>[]; rest: T[] } {
      const groups: Group<T>[] = [];
      let rest = [...list];
      for (const [i, by] of levels.entries()) {
        if (!rest.length) break;
        const found = new Map<string, Group<T> & { seen: Set<string> }>();
        const left: T[] = [];
        for (const t of rest) {
          const about = by(t);
          if (!about) {
            left.push(t);
            continue;
          }
          const key = JSON.stringify(about);
          let g = found.get(key);
          if (!g) {
            g = { key, about, list: [], players: 0, seen: new Set() };
            found.set(key, g);
          }
          g.list.push(t);
          if (g.seen.size < least)
            for (const p of who(t)) {
              g.seen.add(p);
              if (g.seen.size >= least) break;
            }
        }
        // Room is kept for the broadest group.
        const room = most - groups.length - (i < levels.length - 1 ? 1 : 0);
        let taken = 0;
        for (const { seen, ...g } of [...found.values()].sort(
          (a, b) => b.list.length - a.list.length,
        )) {
          const same = groups.find((x) => x.key === g.key);
          if (same) same.list.push(...g.list);
          else if (enough(seen.size) && taken < room) {
            taken++;
            groups.push({ ...g, players: seen.size });
          } else left.push(...g.list);
        }
        rest = left;
      }
      return { groups, rest };
    },
  };
}
