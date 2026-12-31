// The one record of who has which paid plan.
import { randomUUID } from 'node:crypto';
import { hasAccount, isPaidPlan, type PaidPlan, type Plan, planRank } from 'zolvery/platform';
import type { Billing, Grant, Players } from '../core/app';
import { HttpError } from '../core/http';
import type { Store } from '../core/store';
import { createUsage } from './usage';

export const GRANTS_SQL = `
CREATE TABLE billing_grants (
  id TEXT PRIMARY KEY,
  player TEXT NOT NULL,
  plan TEXT NOT NULL,
  source TEXT NOT NULL,
  ref TEXT NOT NULL,
  starts INTEGER NOT NULL,
  until INTEGER,
  UNIQUE (source, ref)
);
CREATE INDEX billing_grants_player ON billing_grants (player);
`;

export interface GrantRow {
  id: string;
  player: string;
  plan: PaidPlan;
  source: string;
  ref: string;
  starts: number;
  until: number | null;
}

export function createGrants(store: Store, players: Players, now = () => Date.now()) {
  const watchers = new Set<(player: string) => void>();
  const changed = (player: string) => {
    for (const fn of watchers) {
      try {
        fn(player);
      } catch (e) {
        console.error(e);
      }
    }
  };

  /** Grants in force for one player. */
  const of = (player: string) =>
    store.all<GrantRow>(
      'SELECT * FROM billing_grants WHERE player = ? AND (until IS NULL OR until > ?) ORDER BY starts',
      player,
      now(),
    );

  const plan = (player: string): Plan =>
    of(player).reduce<Plan>(
      (best, g) => (planRank(g.plan) > planRank(best) ? g.plan : best),
      'free',
    );

  const service: Pick<Billing, 'plan' | 'grant' | 'revoke' | 'spend' | 'left' | 'onChange'> = {
    ...createUsage(store, now),
    plan,
    grant({ player, plan, source = 'grant', ref, until = null }: Grant) {
      if (!isPaidPlan(plan)) throw new HttpError(400, 'Choose a paid plan');
      if (until !== null && !Number.isFinite(until)) throw new HttpError(400, 'Bad end date');
      const who = players.get(player);
      if (!who || !hasAccount(who)) throw new HttpError(404, 'That player was not found');
      const fresh = randomUUID();
      const key = ref ?? fresh;
      const before = store.get<GrantRow>(
        'SELECT * FROM billing_grants WHERE source = ? AND ref = ?',
        source,
        key,
      );
      if (before && before.player === player && before.plan === plan && before.until === until)
        return before.id;
      store.run(
        `INSERT INTO billing_grants (id, player, plan, source, ref, starts, until) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (source, ref) DO UPDATE SET player = excluded.player, plan = excluded.plan, until = excluded.until`,
        fresh,
        player,
        plan,
        source,
        key,
        now(),
        until,
      );
      if (before && before.player !== player) changed(before.player);
      changed(player);
      return before?.id ?? fresh;
    },
    revoke(id) {
      const g = store.get<GrantRow>('SELECT * FROM billing_grants WHERE id = ?', id);
      if (!g) return false;
      store.run('DELETE FROM billing_grants WHERE id = ?', id);
      changed(g.player);
      return true;
    },
    onChange(fn) {
      watchers.add(fn);
      return () => void watchers.delete(fn);
    },
  };

  return {
    service,
    of,
    holders: (p: PaidPlan) =>
      store.get<{ n: number }>(
        'SELECT count(DISTINCT player) AS n FROM billing_grants WHERE plan = ? AND (until IS NULL OR until > ?)',
        p,
        now(),
      )!.n,
    has: (source: string, ref: string) =>
      !!store.get('SELECT 1 FROM billing_grants WHERE source = ? AND ref = ?', source, ref),
    /** The newest grants one source gave. */
    from: (source: string, limit: number) =>
      store.all<GrantRow>(
        `SELECT * FROM billing_grants WHERE source = ? AND (until IS NULL OR until > ?)
         ORDER BY starts DESC LIMIT ?`,
        source,
        now(),
        limit,
      ),
    /** Ends the grant a source named. */
    end(source: string, ref: string) {
      const g = store.get<{ id: string }>(
        'SELECT id FROM billing_grants WHERE source = ? AND ref = ?',
        source,
        ref,
      );
      return g ? service.revoke(g.id) : false;
    },
    /** Drops grants that ran out and tells watchers. */
    sweep() {
      const over = store.all<GrantRow>(
        'SELECT * FROM billing_grants WHERE until IS NOT NULL AND until <= ? LIMIT 500',
        now(),
      );
      for (const g of over) service.revoke(g.id);
    },
  };
}
export type Grants = ReturnType<typeof createGrants>;
