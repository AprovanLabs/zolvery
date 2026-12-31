// Stripe Managed Payments through hosted Checkout and the customer portal.
import { BILLING_TERMS_DRAFT, OFFERS, type Offer, offerOf, SOLD } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import { readCapped } from '../core/http';
import { type News, type PaymentProvider, type Remote, unavailable, verified } from './provider';

const API = 'https://api.stripe.com/v1';
/** The first version with Managed Payments. Periods live on subscription items. */
const VERSION = '2025-03-31.basil';

export interface StripeConfig {
  key: string;
  secret: string;
  /** Stripe price id by offer id. */
  prices: Map<string, string>;
  fetcher?: typeof fetch;
}

/** Reads the `STRIPE_*` settings, or returns null without a key. */
export function stripeFrom(env: NodeJS.ProcessEnv): PaymentProvider | null {
  const key = env.STRIPE_SECRET_KEY?.trim();
  const secret = env.STRIPE_WEBHOOK_SECRET?.trim();
  const listed = env.STRIPE_PRICES?.trim();
  if (!key && !secret && !listed) return null;
  if (!key || !secret || !listed)
    throw new Error('Set all of STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, and STRIPE_PRICES');
  if (!/^(sk|rk)_(test|live)_/.test(key)) throw new Error('STRIPE_SECRET_KEY is not a secret key');
  if (BILLING_TERMS_DRAFT && key.includes('_live_'))
    throw new Error('STRIPE_SECRET_KEY must be a test key while subscription terms are a draft');
  const prices = new Map<string, string>();
  for (const pair of listed.split(',')) {
    const [offer, price, ...rest] = pair.trim().split('=');
    if (!offerOf(offer) || !/^price_\w+$/.test(price ?? '') || rest.length)
      throw new Error(
        `STRIPE_PRICES is "offer=price_..." pairs, with offers ${OFFERS.map((o) => o.id)}`,
      );
    prices.set(offer, price);
  }
  if (![...prices.keys()].some((id) => SOLD.includes(offerOf(id)!.plan)))
    throw new Error(`STRIPE_PRICES needs a price for ${SOLD}`);
  return stripe({ key, secret, prices });
}

class StripeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`Stripe answered ${status} ${code}`);
  }
}
const missing = (e: unknown) => e instanceof StripeError && e.code === 'resource_missing';

const idOf = (v: any): string | null =>
  typeof v === 'string' ? v : typeof v?.id === 'string' ? v.id : null;
const ms = (s: unknown) => (typeof s === 'number' ? s * 1000 : 0);
const path = (kind: string, id: string) => `/${kind}/${encodeURIComponent(id)}`;

function statusOf(s: string): Remote['status'] {
  if (s === 'active' || s === 'trialing') return 'active';
  if (s === 'past_due') return 'late';
  if (s === 'incomplete') return 'pending';
  return 'ended';
}

/** Reads any version of a Stripe event, since only ids are taken from it. */
function newsOf(type: string, o: any): News {
  const sub = (v: unknown): News => {
    const id = idOf(v);
    return id ? { kind: 'subscription', id } : { kind: 'other' };
  };
  const reversed = (v: unknown, why: 'refund' | 'dispute'): News => {
    const charge = idOf(v);
    return charge ? { kind: 'reversed', charge, why } : { kind: 'other' };
  };
  if (type.startsWith('customer.subscription.')) return sub(o.id);
  if (type.startsWith('checkout.session.')) return sub(o.subscription);
  if (type.startsWith('invoice.'))
    return sub(o.parent?.subscription_details?.subscription ?? o.subscription);
  if (type === 'charge.refunded' && o.refunded === true) return reversed(o.id, 'refund');
  if (type === 'charge.dispute.created') return reversed(o.charge, 'dispute');
  return { kind: 'other' };
}

export function stripe({ key, secret, prices, fetcher = fetch }: StripeConfig): PaymentProvider {
  const byPrice = new Map([...prices].map(([offer, price]) => [price, offerOf(offer)!]));
  const checked = new Set<string>();
  let calls = 0;

  async function call(
    method: 'GET' | 'POST' | 'DELETE',
    at: string,
    params: Record<string, string> = {},
    once?: string,
  ): Promise<any> {
    if (calls >= BUDGET.billing.calls) throw unavailable();
    calls++;
    const form = new URLSearchParams(params).toString();
    try {
      let res: Response;
      let data: any;
      try {
        res = await fetcher(API + at + (method === 'GET' && form ? `?${form}` : ''), {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(BUDGET.billing.callMs),
          headers: {
            authorization: `Bearer ${key}`,
            'stripe-version': VERSION,
            ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
            ...(once ? { 'idempotency-key': once } : {}),
          },
          body: method === 'POST' ? form : undefined,
        });
        data = JSON.parse(await readCapped(res, BUDGET.billing.responseBytes));
      } catch (e) {
        console.error(`Stripe ${method} ${at} failed: ${(e as Error).message}`);
        throw unavailable();
      }
      if (res.ok) return data;
      const code = String(data?.error?.code ?? data?.error?.type ?? '');
      if (code !== 'resource_missing')
        console.error(
          `Stripe ${method} ${at} answered ${res.status}: ${String(data?.error?.message ?? code).slice(0, 300)}`,
        );
      throw new StripeError(res.status, code);
    } finally {
      calls--;
    }
  }
  /** For calls whose refusals mean nothing to billing. */
  const must = (...a: Parameters<typeof call>) =>
    call(...a).catch((e) => {
      throw e instanceof StripeError ? unavailable() : e;
    });
  const find = (...a: Parameters<typeof call>) =>
    call(...a).catch((e) => {
      if (missing(e)) return null;
      throw e instanceof StripeError ? unavailable() : e;
    });

  const remote = (s: any): Remote => {
    const item = s.items?.data?.[0];
    const price = item?.price;
    // A price replaced since still counts, by the offer recorded at checkout.
    const offer = byPrice.get(price?.id) ?? offerOf(s.metadata?.offer) ?? null;
    const end = ms(item?.current_period_end ?? s.current_period_end);
    const stop = ms(s.cancel_at);
    return {
      id: s.id,
      customer: idOf(s.customer) ?? '',
      player: typeof s.metadata?.player === 'string' ? s.metadata.player : null,
      offer:
        offer && typeof price?.unit_amount === 'number' && price.currency === 'usd'
          ? { ...offer, cents: price.unit_amount }
          : offer,
      status: statusOf(s.status),
      created: ms(s.created),
      from: ms(item?.current_period_start ?? s.current_period_start),
      until: stop && stop < end ? stop : end,
      renews: !s.cancel_at_period_end && !stop,
    };
  };

  /** Makes sure Stripe charges what the page shows. */
  async function priceFor(offer: Offer) {
    const id = prices.get(offer.id);
    if (!id) throw unavailable();
    if (checked.has(id)) return id;
    const p = await must('GET', path('prices', id));
    if (
      !p.active ||
      p.currency !== 'usd' ||
      p.unit_amount !== offer.cents ||
      p.recurring?.interval !== offer.interval ||
      p.recurring?.interval_count !== 1
    ) {
      console.error(`Stripe price ${id} doesn't match ${offer.id}`);
      throw unavailable();
    }
    checked.add(id);
    return id;
  }

  const get = async (id: string) => {
    const s = await find('GET', path('subscriptions', id));
    return s ? remote(s) : null;
  };

  return {
    name: 'stripe',
    ...(/^(sk|rk)_live_/.test(key) ? { real: true as const } : {}),
    sells: (o) => prices.has(o.id),
    async customer(player) {
      const c = await must(
        'POST',
        '/customers',
        { 'metadata[player]': player },
        `customer-${player}`,
      );
      return c.id;
    },
    async checkout(r) {
      const s = await must('POST', '/checkout/sessions', {
        mode: 'subscription',
        'managed_payments[enabled]': 'true',
        customer: r.customer,
        client_reference_id: r.player,
        'line_items[0][price]': await priceFor(r.offer),
        'line_items[0][quantity]': '1',
        'subscription_data[metadata][player]': r.player,
        'subscription_data[metadata][offer]': r.offer.id,
        success_url: r.done,
        cancel_url: r.back,
        expires_at: String(Math.floor(r.expires / 1000)),
      });
      return { id: s.id, to: s.url };
    },
    async close(id) {
      const at = path('checkout/sessions', id);
      let s = await find('GET', at);
      if (s?.status === 'open')
        s = await call('POST', `${at}/expire`).catch(async (e) => {
          // It may have been paid or expired meanwhile.
          if (!(e instanceof StripeError)) throw e;
          const now = await must('GET', at);
          if (now.status === 'open') throw unavailable();
          return now;
        });
      return idOf(s?.subscription);
    },
    async portal(customer, back) {
      return (await must('POST', '/billing_portal/sessions', { customer, return_url: back })).url;
    },
    get,
    async *live(customer) {
      let after = '';
      for (let i = 0; i < BUDGET.billing.pages; i++) {
        const page = await must('GET', '/subscriptions', {
          limit: String(BUDGET.billing.page),
          ...(customer ? { customer } : {}),
          ...(after ? { starting_after: after } : {}),
        });
        for (const s of page.data) yield remote(s);
        if (!page.has_more || !page.data.length) return;
        after = page.data.at(-1).id;
      }
      throw new Error('Too many subscriptions to list');
    },
    async renew(id, renews) {
      const at = path('subscriptions', id);
      if (renews) {
        // The portal may schedule an end with `cancel_at` instead.
        const s = await must('GET', at);
        const undo: Record<string, string> = s.cancel_at_period_end
          ? { cancel_at_period_end: 'false' }
          : { cancel_at: '' };
        return remote(await must('POST', at, undo));
      }
      return remote(await must('POST', at, { cancel_at_period_end: 'true' }));
    },
    async end(id) {
      try {
        await call('DELETE', path('subscriptions', id));
      } catch (e) {
        if (missing(e)) return;
        if (!(e instanceof StripeError)) throw e;
        const s = await get(id);
        if (s && s.status !== 'ended') throw unavailable();
      }
    },
    async charge(id) {
      const c = await find('GET', path('charges', id));
      return c ? { customer: idOf(c.customer), at: ms(c.created) } : null;
    },
    event(raw, headers) {
      const e = verified(secret, raw, headers);
      return { id: String(e.id), news: newsOf(String(e.type), e.data?.object ?? {}) };
    },
  };
}
