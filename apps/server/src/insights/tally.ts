// Counts kept in memory between two sends.
import type { Traits } from 'zolvery/platform';
import type { ServerEvent } from '../flags/posthog';

export const ACTIVITY_EVENT = 'zolvery activity';

/** Sums counts by a few fixed labels. Past `most` groups, new ones are dropped. */
export function tally(most: number) {
  let groups = new Map<string, { about: Traits; count: number }>();
  return {
    add(about: Traits, n = 1) {
      const key = JSON.stringify(about);
      const g = groups.get(key);
      if (g) g.count += n;
      else if (groups.size < most) groups.set(key, { about, count: n });
    },
    /** Takes everything counted since the last call. */
    take(): ServerEvent[] {
      const out = [...groups.values()].map(({ about, count }) => ({
        event: ACTIVITY_EVENT,
        properties: { app: 'zolvery-server', ...about, count },
      }));
      groups = new Map();
      return out;
    },
  };
}
