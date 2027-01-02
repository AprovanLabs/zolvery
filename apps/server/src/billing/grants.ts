// The one record of who has which paid plan.
import { randomUUID } from 'node:crypto';
import { hasAccount, isPaidPlan, type PaidPlan, type Plan, planRank } from 'zolvery/platform';
import type { Billing, Grant, Players } from '../core/app';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';
import { listeners, lookups } from '../core/shared';
import type { Store } from '../core/store';
import { createGames, createUsage } from './usage';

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
  const watchers = listeners<[string]>({ after: store });
  const kept = lookups<GrantRow[]>(store, BUDGET.billing.cached);
  const changed = async (player: string) => {
    kept.drop(player);
    await watchers.tell(player);
  };

  /** Grants in force for one player. */
  const of = async (player: string) => {
    const all = await kept.get(player, () =>
      store.all<GrantRow>(
        'SELECT * FROM billing_grants WHERE player = ? AND (until IS NULL OR until > ?) ORDER BY starts, id',
        player,
        now(),
      ),
    );
    const t = now();
    return all!.filter((g) => g.until === null || g.until > t);
  };

  const plan = async (player: string): Promise<Plan> =>
    (await of(player)).reduce<Plan>(
      (best, g) => (planRank(g.plan) > planRank(best) ? g.plan : best),
      'free',
    );

  const drop = (where: string, ...params: (string | number)[]) =>
    store.tx(async () => {
      const g = await store.get<{ player: string }>(
        `DELETE FROM billing_grants WHERE ${where} RETURNING player`,
        ...params,
      );
      if (g) await changed(g.player);
      return !!g;
    });

  const service: Pick<
    Billing,
    'plan' | 'grant' | 'revoke' | 'spend' | 'left' | 'games' | 'count' | 'onChange'
  > = {
    ...createUsage(store, now),
    ...createGames(store, now),
    plan,
    async grant({ player, plan, source = 'grant', ref, until = null }: Grant) {
      if (!isPaidPlan(plan)) throw new HttpError(400, 'Choose a paid plan');
      if (until !== null && !Number.isFinite(until)) throw new HttpError(400, 'Bad end date');
      const fresh = randomUUID();
      const key = ref ?? fresh;
      return store.tx(async () => {
        const who = await players.get(player);
        if (!who || !hasAccount(who)) throw new HttpError(404, 'That player was not found');
        const before = await store.get<GrantRow>(
          'SELECT * FROM billing_grants WHERE source = ? AND ref = ?',
          source,
          key,
        );
        if (before && before.player === player && before.plan === plan && before.until === until)
          return before.id;
        const { id } = (await store.get<{ id: string }>(
          `INSERT INTO billing_grants (id, player, plan, source, ref, starts, until) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (source, ref) DO UPDATE SET player = excluded.player, plan = excluded.plan, until = excluded.until
           RETURNING id`,
          fresh,
          player,
          plan,
          source,
          key,
          now(),
          until,
        ))!;
        if (before && before.player !== player) await changed(before.player);
        await changed(player);
        return id;
      });
    },
    revoke: (id) => drop('id = ?', id),
    onChange: watchers.add,
  };

  return {
    service,
    of,
    holders: async (p: PaidPlan) =>
      (await store.get<{ n: number }>(
        'SELECT count(DISTINCT player) AS n FROM billing_grants WHERE plan = ? AND (until IS NULL OR until > ?)',
        p,
        now(),
      ))!.n,
    has: async (source: string, ref: string) =>
      !!(await store.get('SELECT 1 FROM billing_grants WHERE source = ? AND ref = ?', source, ref)),
    /** The newest grants one source gave. */
    from: async (source: string, limit: number) =>
      store.all<GrantRow>(
        `SELECT * FROM billing_grants WHERE source = ? AND (until IS NULL OR until > ?)
         ORDER BY starts DESC LIMIT ?`,
        source,
        now(),
        limit,
      ),
    /** Ends the grant a source named. */
    end: (source: string, ref: string) => drop('source = ? AND ref = ?', source, ref),
    /** Drops every grant of a deleted account, inside the deleting transaction. */
    async forget(player: string) {
      kept.drop(player);
      await store.run('DELETE FROM billing_grants WHERE player = ?', player);
    },
    /** Drops grants that ran out and tells watchers. */
    async sweep() {
      const over = await store.all<{ id: string }>(
        'SELECT id FROM billing_grants WHERE until IS NOT NULL AND until <= ? LIMIT 500',
        now(),
      );
      // One renewed meanwhile stays.
      for (const g of over) await drop('id = ? AND until IS NOT NULL AND until <= ?', g.id, now());
    },
  };
}
export type Grants = ReturnType<typeof createGrants>;
