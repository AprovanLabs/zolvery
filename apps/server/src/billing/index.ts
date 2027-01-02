import type { IncomingMessage } from 'node:http';
import {
  type Actor,
  ALLOWANCES,
  allowance,
  BILLING_TERMS,
  BILLING_TERMS_DRAFT,
  type BillingRedirect,
  type BillingState,
  billingOn,
  CLIENT_HEADER,
  can,
  DEFAULT_PLANS,
  ENTITLEMENT_IDS,
  type Entitlement,
  type Entitlements,
  entitlementsOf,
  type FlagClient,
  GIFT_DAYS,
  type Gifts,
  givesMore,
  hasAccount,
  holderOf,
  isPaidPlan,
  isPlan,
  isProvided,
  offerOf,
  type PaidPlan,
  PLANS,
  type PlanConfig,
  type PretendCheckout,
  planRank,
  plansElsewhere,
  plansOf,
  plansOnSale,
  plansReach,
  readPlanConfig,
  type SetGift,
  type SetRenewal,
  SOLD,
  type StartCheckout,
  specOf,
} from 'zolvery/platform';
import { BILLING, defineFeature, PLAYERS, type Provision, serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import { type Ctx, clientOf, HttpError, type RouteOptions } from '../core/http';
import { limiter } from '../core/limit';
import * as sequential from '../core/seq';
import { body, gameFor } from '../core/shared';
import type { Store } from '../core/store';
import { FLAGS_SERVICE } from '../flags/contract';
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
import { GAMES_SQL, USAGE_SQL } from './usage';

const FLAG = 'zolvery-billing';

/** Why paid plans can't be on for everyone outside development, or null. */
export function unready(provider: PaymentProvider | null, draft: boolean = BILLING_TERMS_DRAFT) {
  if (draft) return 'Paid plans open to everyone once the subscription terms are final.';
  if (!provider?.real) return 'Paid plans open to everyone only with live Stripe settings.';
  return null;
}

/**
 * Where a request comes from, for paid plans. Callers that name no client count as the
 * website, so leaving the header out lifts no limit.
 */
function clientFor(req: IncomingMessage): FlagClient {
  const c = clientOf(req);
  return c.platform === 'other' &&
    req.headers[CLIENT_HEADER] === undefined &&
    !/zolvery/i.test(req.headers['user-agent'] ?? '')
    ? { platform: 'web' }
    : c;
}

/** Subscriptions bought through a payment provider. Other features ask `BILLING`. */
export const SUBSCRIPTIONS = serviceKey<Subscriptions>('subscriptions');

const GIFT = 'moderator';
const DAY = 86_400_000;

/** Builds the feature. Tests pass their own provider. */
export const billingFeature = (
  given?: (store: Store) => PaymentProvider,
  draft: boolean = BILLING_TERMS_DRAFT,
) =>
  defineFeature({
    name: 'billing',
    after: ['auth', 'flags'],
    migrations: [GRANTS_SQL, SUBSCRIPTIONS_SQL, FAKE_SQL, USAGE_SQL, GAMES_SQL],
    async setup(app) {
      const { store, config } = app;
      const players = app.services.get(PLAYERS);
      const grants = createGrants(store, players);
      const real = given?.(store) ?? stripeFrom(config.env);
      const fake: FakeProvider | null = !real && config.dev ? fakeProvider(store) : null;
      const provider = real ?? fake;
      const release = app.services.get(FLAGS_SERVICE);
      const plans = release.configure<PlanConfig>('zolvery-plans', DEFAULT_PLANS, (raw) => {
        const r = readPlanConfig(raw);
        return 'refused' in r ? r : { value: r.config };
      });
      const provided = new Map<Entitlement, Provision>([['match.ranked', { counted: true }]]);
      const has = (e: Entitlement, a?: Actor, req?: IncomingMessage) => {
        const how = provided.get(e);
        return !!how && (how.on?.(a, req) ?? true);
      };
      /** Whether this server can give what `p` is for. */
      const sold = (p: PaidPlan) =>
        SOLD.includes(p) ||
        ENTITLEMENT_IDS.some(
          (e) =>
            specOf(e).provided && has(e) && givesMore(plans.get(), e, p, PLANS[planRank(p) - 1]),
        );
      const offered = (p: PaidPlan) => sold(p) && plans.get().tiers[p].status === 'on';
      const carry = (c: PlanConfig): { plans?: PlanConfig } =>
        JSON.stringify(c) === JSON.stringify(DEFAULT_PLANS) ? {} : { plans: c };
      /** What actors carry beside their plan, inside and outside the places gates reach. */
      const both = (c: PlanConfig) => ({ here: carry(c), elsewhere: carry(plansElsewhere(c)) });
      let carried = both(plans.get());
      plans.onChange((c) => {
        carried = both(c);
      });
      const subs =
        provider &&
        (await createSubscriptions({
          store,
          players,
          grants,
          provider,
          origin: config.origin,
          sold: offered,
        }));

      const blocked = config.dev ? null : unready(provider, draft);
      release.guard(FLAG, (rule) => (rule.mode === 'all' ? blocked : null));
      const everyone = () => release.everyone(FLAG);
      const anyone = () => release.anyone(FLAG);
      const on = (a: Actor) => everyone() || (anyone() && release.on(FLAG, release.subject(a)));
      // Real money is taken only once paid plans are on for everyone.
      const selling = () => !provider?.real || (!draft && everyone());

      players.onDelete(async (id) => {
        await grants.forget(id);
        await store.run('DELETE FROM billing_usage WHERE player = ?', id);
        await store.run('DELETE FROM billing_games WHERE player = ?', id);
        subs?.forget(id);
        await detach(store, id);
        return async () => {
          await subs?.recount();
          void subs?.pay();
        };
      });
      // What was bought is looked after whether or not paid plans are on.
      if (subs) {
        app.services.provide(SUBSCRIPTIONS, subs);
        app.onClose(subs.close);
        app.every(BUDGET.billing.retryMs, subs.pay);
        app.onStart(() => {
          subs.reconcile().catch((e) => console.error('Billing: reconciliation failed', e));
        });
      }
      app.every(BUDGET.billing.retryMs, grants.sweep);

      const plan = async (player: string) => {
        if (!anyone()) return 'free';
        const best = await grants.service.plan(player);
        if (best === 'free' || everyone()) return best;
        const who = await players.get(player);
        return who && billingOn(who) ? best : 'free';
      };
      app.services.provide(BILLING, {
        ...grants.service,
        get enabled() {
          return everyone();
        },
        get anyone() {
          return anyone();
        },
        disclosed: (a) => billingOn(a) || everyone() || !!subs?.any(),
        plan,
        get plans() {
          return plans.get();
        },
        provide: (what, how = {}) => void provided.set(what, how),
        holders: async (p) => (anyone() ? await grants.holders(p) : 0),
        async entitle(a, req) {
          const id = hasAccount(a) ? a.id : null;
          if (on(a))
            return {
              ...a,
              plan: id ? await grants.service.plan(id) : 'free',
              ...(everyone() ? {} : { preview: true as const }),
              // Work in the background judges the account alone.
              ...(!req || plansReach(plans.get(), clientFor(req))
                ? carried.here
                : carried.elsewhere),
            };
          return id && (await subs?.has(id)) ? { ...a, subscribed: true } : a;
        },
      });

      const state = async (a: Actor): Promise<BillingState> => {
        const id = hasAccount(a) ? a.id : null;
        const bought = (await subs?.state(id)) ?? { offers: [], subscription: null, portal: false };
        if (!billingOn(a)) return { ...bought, plan: 'free', gift: null, offers: [], off: true };
        const gift = (id ? await grants.of(id) : [])
          .filter((g) => g.source !== provider?.name)
          .sort((x, y) => planRank(y.plan) - planRank(x.plan))[0];
        return {
          plan: id ? await grants.service.plan(id) : 'free',
          gift: gift ? { plan: gift.plan, until: gift.until } : null,
          ...bought,
          ...(selling() ? {} : { offers: [] }),
        };
      };
      const pace = limiter(BUDGET.billing.perMinute, 60_000);
      const buyer = ({ actor }: Ctx) => {
        if (!subs) throw unavailable();
        pace(actor.id!);
        return { subs, id: actor.id! };
      };
      const released = (a: Actor) => billingOn(a);
      // Whoever pays can always see and cancel their subscription.
      const kept = (a: Actor) => billingOn(a) || !!a.subscribed;
      const manage: RouteOptions = { shown: kept, allow: 'plan.manage' };

      app.route('GET /api/billing', async ({ actor }) => state(actor), { shown: kept });

      const reads = limiter(BUDGET.billing.readsPerMinute, 60_000);
      app.route('GET /api/entitlements', async ({ actor, req }): Promise<Entitlements> => {
        if (!billingOn(actor)) return entitlementsOf(actor);
        const absent = ENTITLEMENT_IDS.filter((e) => specOf(e).provided && !has(e, actor, req));
        const c = { ...plansOf(actor), absent };
        const a = { ...actor, plans: c };
        const usage: Entitlements['usage'] = {};
        if (hasAccount(a)) {
          reads(a.id!);
          const games = await grants.service.games(a);
          if (games) usage['games.daily'] = games;
          for (const e of ALLOWANCES) {
            const how = provided.get(e);
            const most = allowance(a, e);
            if (!how || !most || !isProvided(c, e)) continue;
            // Bounds every plan shares alike need no counting here.
            if (!billingOn(a, e) && !holderOf(a, e)) continue;
            if (how.counted) {
              const l = await grants.service.left(a, e);
              if (l) usage[e] = { used: l.most - l.left, most: l.most };
            } else if (how.used) {
              const u = await how.used(a, most);
              if (u !== null) usage[e] = typeof u === 'number' ? { used: u, most } : u;
            }
          }
        }
        const buy = subs && selling() && !isPaidPlan(a.plan) ? plansOnSale(await state(a)) : [];
        return entitlementsOf(a, usage, buy);
      });
      app.route(
        'POST /api/entitlements/games/:slug',
        async ({ actor, params }) => {
          const game = await gameFor(app, actor, params.slug, 'game.play');
          if (!game.private) await grants.service.count(actor, game.slug, async () => {});
          const g = await grants.service.games(actor);
          if (!g) throw new HttpError(404, 'Not found');
          return g;
        },
        { shown: (a) => billingOn(a, 'games.daily'), allow: 'plan.manage' },
      );
      app.route(
        'POST /api/billing/checkout',
        async (ctx): Promise<BillingRedirect> => {
          const { offer: wanted, agree, next } = body<StartCheckout>(await ctx.body());
          const { subs, id } = buyer(ctx);
          if (!selling()) throw unavailable();
          const offer = offerOf(wanted);
          if (!offer || !subs.offers().includes(offer)) throw new HttpError(400, 'Choose a plan');
          if (agree !== BILLING_TERMS)
            throw new HttpError(400, 'Agree to the subscription terms first');
          return { to: await subs.checkout(id, offer, next) };
        },
        { shown: released, allow: 'plan.buy' },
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
          if (renews && !selling()) throw unavailable();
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

      const open = async (only?: string) => {
        if (!only) return anyone();
        const who = await players.get(only);
        return !!who && billingOn(who);
      };
      const gifts = async (only?: string): Promise<Gifts> => ({
        ...((await open(only)) ? {} : { closed: true as const }),
        plans: PLANS.filter(isPaidPlan).filter(sold),
        gifts: await sequential.map(
          only
            ? (await grants.of(only)).filter((g) => g.source === GIFT)
            : await grants.from(GIFT, BUDGET.billing.gifts),
          async (g) => ({
            player: g.player,
            name: (await players.get(g.player))?.name ?? 'Former player',
            plan: g.plan,
            until: g.until,
          }),
        ),
        subscribers: (await store.get<{ n: number }>(
          "SELECT count(*) AS n FROM billing_subscriptions WHERE status != 'ended' AND player IS NOT NULL",
        ))!.n,
      });
      const moderate = { allow: 'moderate' } as const;
      app.route('GET /api/billing/gifts', async () => gifts(), moderate);
      app.route(
        'GET /api/billing/gifts/:player',
        async ({ params }) => gifts(params.player),
        moderate,
      );
      // Moderators can take a gift back while paid plans are off.
      app.route(
        'POST /api/billing/gifts/:player',
        async ({ params: { player }, body: read }) => {
          const { plan, days = null } = body<SetGift>(await read());
          if (plan === null) await grants.end(GIFT, player);
          else {
            if (!anyone()) throw new HttpError(404, 'Not found');
            if (!(await open(player)))
              throw new HttpError(409, "Paid plans aren't on for this player");
            if (!isPaidPlan(plan)) throw new HttpError(400, 'Choose a paid plan');
            if (days !== null && !(Number.isInteger(days) && days > 0 && days <= GIFT_DAYS))
              throw new HttpError(400, `Choose 1 to ${GIFT_DAYS} days`);
            const until = days === null ? null : Date.now() + days * DAY;
            await grants.service.grant({ player, plan, source: GIFT, ref: player, until });
          }
          return gifts(player);
        },
        { shown: (a) => anyone() || can(a, 'moderate'), ...moderate },
      );

      // Lets tests and local development try a plan.
      if (config.dev)
        app.route(
          'POST /api/dev/plan',
          async ({ actor, body: read }) => {
            if (!hasAccount(actor)) throw new HttpError(401, 'Sign in first');
            const { plan } = body<{ plan: unknown }>(await read());
            if (!isPlan(plan)) throw new HttpError(400, 'Choose free, pro, or max');
            const player = actor.id!;
            if (plan === 'free') await grants.end('dev', player);
            else await grants.service.grant({ player, plan, source: 'dev', ref: player });
            return { plan: await grants.service.plan(player) };
          },
          { shown: released },
        );
      if (fake && subs) {
        const opened = async ({ actor, params }: Ctx): Promise<PretendCheckout> => {
          const c = await fake.opened(params.id, actor.id!);
          if (!c) throw new HttpError(404, 'This checkout has closed');
          return c;
        };
        const pretend: RouteOptions = { shown: released, allow: 'plan.manage' };
        app.route('GET /api/dev/checkout/:id', opened, pretend);
        app.route(
          'POST /api/dev/checkout/:id',
          async (ctx): Promise<BillingRedirect> => {
            await opened(ctx);
            const { id, to } = await fake.pay(ctx.params.id);
            const { raw, headers } = fake.webhook({ kind: 'subscription', id });
            await subs.handle(fake.event(Buffer.from(raw), headers));
            return { to };
          },
          pretend,
        );
      }
    },
  });

export default billingFeature();
