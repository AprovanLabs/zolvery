// Counts kept in memory between two sends.
import type { Traits } from 'zolvery/platform';
import type { ServerEvent } from '../flags/posthog';
import { type Behind, EVERYONE, type Minimum } from './minimum';

export const ACTIVITY_EVENT = 'zolvery activity';

/** Where a count may be shown. */
export interface Counted {
  /** Labels of the groups it belongs to, narrowest first. Shown only with enough players. */
  groups?: Traits[];
  /** Labels of the plain count across everyone, for what no group can show. */
  overall?: Traits;
}

interface Held extends Counted {
  since: number;
  count: number;
  more: Record<string, number>;
  /** At most as many players as the minimum asks for. Never sent. */
  who: Set<string>;
}

const sum = (into: Record<string, number>, more: Record<string, number>) => {
  for (const [k, n] of Object.entries(more)) into[k] = (into[k] ?? 0) + n;
};

/**
 * Sums counts by a few fixed labels. Past `most` groups, new ones are dropped.
 * Counts of groups too small wait up to `wait` ms for more players.
 */
export function tally(most: number, min: Minimum, wait: number) {
  let held = new Map<string, Held>();
  return {
    /** Counts one more, done by `who`, and adds `more` to the group's sums. */
    add(where: Counted, who: readonly string[], now: number, more: Record<string, number> = {}) {
      const key = JSON.stringify([where.groups, where.overall]);
      let h = held.get(key);
      if (!h) {
        if (held.size >= most) return;
        h = { ...where, since: now, count: 0, more: {}, who: new Set() };
        held.set(key, h);
      }
      h.count++;
      sum(h.more, more);
      for (const p of who) if (h.who.size < min.least) h.who.add(p);
    },
    /** Takes what may be sent now. `last` also settles everything still waiting. */
    take(now: number, last = false): ServerEvent[] {
      const out: ServerEvent[] = [];
      const send = (behind: Behind, about: Traits, list: Held[]) => {
        if (!min.enough(behind)) return;
        const more: Record<string, number> = {};
        if (behind !== EVERYONE) for (const h of list) sum(more, h.more);
        const count = list.reduce((n, h) => n + h.count, 0);
        out.push({
          event: ACTIVITY_EVENT,
          properties: { app: 'zolvery-server', ...about, count, ...more },
        });
      };
      const all = [...held.entries()];
      const depth = Math.max(0, ...all.map(([, h]) => h.groups?.length ?? 0));
      const { groups, rest } = min.split(
        all,
        Array.from(
          { length: depth },
          (_, i) =>
            ([, h]: [string, Held]) =>
              h.groups?.[i],
        ),
        ([, h]) => h.who,
      );
      for (const g of groups)
        send(
          g.players,
          g.about,
          g.list.map(([, h]) => h),
        );

      // What would fall into the same plain count waits and leaves together.
      const waiting = new Map<string, [string, Held][]>();
      for (const e of rest) {
        const k = JSON.stringify(e[1].overall ?? e[1].groups?.at(-1));
        const list = waiting.get(k);
        if (list) list.push(e);
        else waiting.set(k, [e]);
      }
      held = new Map();
      for (const list of waiting.values()) {
        const { overall } = list[0][1];
        const grouped = list.some(([, h]) => h.groups?.length);
        if (grouped && !last && list.every(([, h]) => now - h.since < wait)) {
          for (const [k, h] of list) held.set(k, h);
        } else if (overall)
          send(
            EVERYONE,
            overall,
            list.map(([, h]) => h),
          );
      }
      return out;
    },
  };
}
