import {
  type Actor,
  BILLING_TERMS,
  type BillingRedirect,
  type BillingState,
  GIFT_DAYS,
  type Gifts,
  hasAccount,
  isPaidPlan,
  isPlan,
  offerOf,
  type PretendCheckout,
  planRank,
  type SetGift,
  type SetRenewal,
  type StartCheckout,
} from 'zolvery/platform';
import { BILLING, defineFeature, NO_BILLING, PLAYERS, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, HttpError } from '../core/http';
import { limiter } from '../core/limit';
import type { Store } from '../core/store';
import { body } from '../matches/shared';
import { FAKE_SQL, type FakeProvider, fakeProvider } from './fake';
import { createGrants, GRANTS_SQL } from './grants';
import { type PaymentProvider, unavailable } from './provider';
import { stripeFrom } from './stripe';
import {
  createSubscriptions,
  detach,
  SUBSCRIPTIONS_SQL,
  type Subscriptions,
} from './subscriptions';
import { USAGE_SQL } from './usage';

/** Whether `ZOLVERY_BILLING` turns paid plans on. */
export function billingEnabled(env: NodeJS.ProcessEnv): boolean {
  const raw = env.ZOLVERY_BILLING?.trim() ?? '';
  if (!['', '0', '1'].includes(raw)) throw new Error('ZOLVERY_BILLING is 0 or 1');
  return raw === '1';
}

/** Subscriptions bought through a payment provider. Other features ask `BILLING`. */
export const SUBSCRIPTIONS = serviceKey<Subscriptions>('subscriptions');

const GIFT = 'moderator';
const DAY = 86_400_000;

/** Builds the feature. Tests pass their own provider. */
export const billingFeature = (given?: (store: Store) => PaymentProvider) =>
  defineFeature({
    name: 'billing',
    after: ['auth'],
    migrations: [GRANTS_SQL, SUBSCRIPTIONS_SQL, FAKE_SQL, USAGE_SQL],
    setup(app) {
      const { store, config } = app;
      const players = app.services.get(PLAYERS);
      const on = billingEnabled(config.env);
      const grants = on ? createGrants(store, players) : null;
      const real = given?.(store) ?? stripeFrom(config.env);
      const fake: FakeProvider | null = !real && on && config.dev ? fakeProvider(store) : null;
      const provider = real ?? fake;
      const subs =
        provider &&
        createSubscriptions({ store, players, grants, provider, origin: config.origin });

      players.onDelete((id) => {
        store.run('DELETE FROM billing_grants WHERE player = ?', id);
        store.run('DELETE FROM billing_usage WHERE player = ?', id);
        detach(store, id);
        return () => void subs?.pay();
      });
      if (subs) {
        app.services.provide(SUBSCRIPTIONS, subs);
        app.onClose(subs.close);
        // Cancellations owed to deleted accounts go on even with billing off.
        app.every(BUDGET.billing.retryMs, subs.pay);
        app.onStart(() => {
          (on ? subs.reconcile() : subs.pay()).catch((e) =>
            console.error('Billing: reconciliation failed', e),
          );
        });
      }
      if (!grants) return app.services.provide(BILLING, NO_BILLING);

      app.services.provide(BILLING, grants.service);
      app.every(BUDGET.billing.retryMs, grants.sweep);

      const state = (a: Actor): BillingState => {
        const id = hasAccount(a) ? a.id : null;
        const gift = (id ? grants.of(id) : [])
          .filter((g) => g.source !== provider?.name)
          .sort((x, y) => planRank(y.plan) - planRank(x.plan))[0];
        return {
          plan: id ? grants.service.plan(id) : 'free',
          gift: gift ? { plan: gift.plan, until: gift.until } : null,
          ...(subs?.state(id) ?? { offers: [], subscription: null, portal: false }),
        };
      };
      const pace = limiter(BUDGET.billing.perMinute, 60_000);
      const buyer = ({ actor }: Ctx) => {
        if (!subs) throw unavailable();
        pace(actor.id!);
        return { subs, id: actor.id! };
      };
      const manage = { allow: 'plan.manage' } as const;

      app.route('GET /api/billing', ({ actor }) => state(actor));
      app.route(
        'POST /api/billing/checkout',
        async (ctx): Promise<BillingRedirect> => {
          const { offer: wanted, agree, next } = body<StartCheckout>(await ctx.body());
          const { subs, id } = buyer(ctx);
          const offer = offerOf(wanted);
          if (!offer || !subs.offers().includes(offer)) throw new HttpError(400, 'Choose a plan');
          if (agree !== BILLING_TERMS)
            throw new HttpError(400, 'Agree to the subscription terms first');
          return { to: await subs.checkout(id, offer, next) };
        },
        { allow: 'plan.buy' },
      );
      app.route(
        'POST /api/billing/confirm',
        async (ctx) => {
          const { subs, id } = buyer(ctx);
          await subs.confirm(id);
          return state(ctx.actor);
        },
        manage,
      );
      app.route(
        'POST /api/billing/portal',
        async (ctx): Promise<BillingRedirect> => {
          const { next } = body<{ next: string }>(await ctx.body());
          const { subs, id } = buyer(ctx);
          return { to: await subs.portal(id, next) };
        },
        manage,
      );
      app.route(
        'POST /api/billing/renew',
        async (ctx) => {
          const { renews } = body<SetRenewal>(await ctx.body());
          if (typeof renews !== 'boolean') throw new HttpError(400, 'Say whether to renew');
          if (renews) ctx.require('plan.buy');
          const { subs, id } = buyer(ctx);
          await subs.renew(id, renews);
          return state(ctx.actor);
        },
        manage,
      );

      if (subs) {
        app.route('POST /api/billing/webhook', async ({ raw, req }) => {
          await subs.handle(provider!.event(await raw(), req.headers));
          return { ok: true };
        });
        app.every(BUDGET.billing.reconcileMs, subs.reconcile);
      }

      const gifts = (only?: string): Gifts => ({
        gifts: (only
          ? grants.of(only).filter((g) => g.source === GIFT)
          : grants.from(GIFT, BUDGET.billing.gifts)
        ).map((g) => ({
          player: g.player,
          name: players.get(g.player)?.name ?? 'Former player',
          plan: g.plan,
          until: g.until,
        })),
        subscribers: store.get<{ n: number }>(
          "SELECT count(*) AS n FROM billing_subscriptions WHERE status != 'ended' AND player IS NOT NULL",
        )!.n,
      });
      const moderate = { allow: 'moderate' } as const;
      app.route('GET /api/billing/gifts', () => gifts(), moderate);
      app.route('GET /api/billing/gifts/:player', ({ params }) => gifts(params.player), moderate);
      app.route(
        'POST /api/billing/gifts/:player',
        async ({ params: { player }, body: read }) => {
          const { plan, days = null } = body<SetGift>(await read());
          if (plan === null) grants.end(GIFT, player);
          else {
            if (!isPaidPlan(plan)) throw new HttpError(400, 'Choose a paid plan');
            if (days !== null && !(Number.isInteger(days) && days > 0 && days <= GIFT_DAYS))
              throw new HttpError(400, `Choose 1 to ${GIFT_DAYS} days`);
            const until = days === null ? null : Date.now() + days * DAY;
            grants.service.grant({ player, plan, source: GIFT, ref: player, until });
          }
          return gifts(player);
        },
        moderate,
      );

      // Lets tests and local development try a plan.
      if (config.dev)
        app.route('POST /api/dev/plan', async ({ actor, body: read }) => {
          if (!hasAccount(actor)) throw new HttpError(401, 'Sign in first');
          const { plan } = body<{ plan: unknown }>(await read());
          if (!isPlan(plan)) throw new HttpError(400, 'Choose free, pro, or max');
          const player = actor.id!;
          if (plan === 'free') grants.end('dev', player);
          else grants.service.grant({ player, plan, source: 'dev', ref: player });
          return { plan: grants.service.plan(player) };
        });
      if (fake && subs) {
        const opened = ({ actor, params }: Ctx): PretendCheckout => {
          const c = fake.opened(params.id, actor.id!);
          if (!c) throw new HttpError(404, 'This checkout has closed');
          return c;
        };
        app.route('GET /api/dev/checkout/:id', opened, manage);
        app.route(
          'POST /api/dev/checkout/:id',
          async (ctx): Promise<BillingRedirect> => {
            opened(ctx);
            const { id, to } = fake.pay(ctx.params.id);
            const { raw, headers } = fake.webhook({ kind: 'subscription', id });
            await subs.handle(fake.event(Buffer.from(raw), headers));
            return { to };
          },
          manage,
        );
      }
    },
  });

export default billingFeature();
