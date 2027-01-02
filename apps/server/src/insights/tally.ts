// Counts kept in memory between two sends.
import type { Traits } from 'zolvery/platform';
import type { ServerEvent } from '../flags/posthog';

export const ACTIVITY_EVENT = 'zolvery activity';

/** Sums counts by a few fixed labels. Past `most` groups, new ones are dropped. */
export function tally(most: number) {
  let groups = new Map<string, { about: Traits; count: number; more: Record<string, number> }>();
  return {
    /** Counts one more, and adds `more` to the group's sums. */
    add(about: Traits, more: Record<string, number> = {}) {
      const key = JSON.stringify(about);
      let g = groups.get(key);
      if (!g) {
        if (groups.size >= most) return;
        g = { about, count: 0, more: {} };
        groups.set(key, g);
      }
      g.count++;
      for (const [k, n] of Object.entries(more)) g.more[k] = (g.more[k] ?? 0) + n;
    },
    /** Takes everything counted since the last call. */
    take(): ServerEvent[] {
      const out = [...groups.values()].map(({ about, count, more }) => ({
        event: ACTIVITY_EVENT,
        properties: { app: 'zolvery-server', ...about, count, ...more },
      }));
      groups = new Map();
      return out;
    },
  };
}
