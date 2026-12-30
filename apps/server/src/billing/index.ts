import { hasAccount, isPlan } from 'zolvery/platform';
import { BILLING, defineFeature, NO_BILLING, PLAYERS } from '../core/app';
import { HttpError } from '../core/http';
import { body } from '../matches/shared';
import { createGrants, GRANTS_SQL } from './grants';

/** Whether `ZOLVERY_BILLING` turns paid plans on. */
export function billingEnabled(env: NodeJS.ProcessEnv): boolean {
  const raw = env.ZOLVERY_BILLING?.trim() ?? '';
  if (!['', '0', '1'].includes(raw)) throw new Error('ZOLVERY_BILLING is 0 or 1');
  return raw === '1';
}

export default defineFeature({
  name: 'billing',
  after: ['auth'],
  migrations: [GRANTS_SQL],
  setup(app) {
    const players = app.services.get(PLAYERS);
    players.onDelete((id) => void app.store.run('DELETE FROM billing_grants WHERE player = ?', id));
    if (!billingEnabled(app.config.env)) return app.services.provide(BILLING, NO_BILLING);

    const grants = createGrants(app.store, players);
    app.services.provide(BILLING, grants.service);
    app.every(10 * 60_000, grants.sweep);

    // Lets tests and local development try a plan.
    if (app.config.dev)
      app.route('POST /api/dev/plan', async ({ actor, body: read }) => {
        if (!hasAccount(actor)) throw new HttpError(401, 'Sign in first');
        const { plan } = body<{ plan: unknown }>(await read());
        if (!isPlan(plan)) throw new HttpError(400, 'Choose free, pro, or max');
        const player = actor.id!;
        if (plan === 'free') grants.end('dev', player);
        else grants.service.grant({ player, plan, source: 'dev', ref: player });
        return { plan: grants.service.plan(player) };
      });
  },
});
