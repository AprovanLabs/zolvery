// Counts what each player used of their daily allowances.
import { type Actor, type Allowance, allowance } from 'zolvery/platform';
import { platformDay } from 'zolvery/runtime';
import { HttpError } from '../core/http';
import type { Store } from '../core/store';

export const USAGE_SQL = `
CREATE TABLE billing_usage (
  player TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  used INTEGER NOT NULL,
  PRIMARY KEY (player, kind)
);
`;

export function createUsage(store: Store, now = () => Date.now()) {
  return {
    async left(actor: Actor, kind: Allowance) {
      const most = allowance(actor, kind);
      if (most === null || !actor.id) return null;
      const row = await store.get<{ used: number }>(
        'SELECT used FROM billing_usage WHERE player = ? AND kind = ? AND day = ?',
        actor.id,
        kind,
        platformDay(now()),
      );
      return { left: Math.max(0, most - (row?.used ?? 0)), most };
    },
    async spend<T>(actor: Actor, kind: Allowance, work: () => Promise<T>, refusal: string) {
      const max = allowance(actor, kind);
      if (max === null || !actor.id) return work();
      const day = platformDay(now());
      const { changes } = await store.run(
        `INSERT INTO billing_usage (player, kind, day, used) VALUES (?, ?, ?, 1)
         ON CONFLICT (player, kind) DO UPDATE SET
           used = CASE WHEN billing_usage.day = excluded.day THEN billing_usage.used + 1 ELSE 1 END,
           day = excluded.day
         WHERE billing_usage.day != excluded.day OR billing_usage.used < ?`,
        actor.id,
        kind,
        day,
        max,
      );
      if (!changes) throw new HttpError(429, refusal, 'limit');
      try {
        return await work();
      } catch (e) {
        await store.run(
          'UPDATE billing_usage SET used = used - 1 WHERE player = ? AND kind = ? AND day = ? AND used > 0',
          actor.id,
          kind,
          day,
        );
        throw e;
      }
    },
  };
}
