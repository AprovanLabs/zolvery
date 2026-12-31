import { expect, it, vi } from 'vitest';
import { offerOf } from 'zolvery/platform';
import { sign, verified } from './provider';
import { stripe, stripeFrom } from './stripe';

const secret = 'whsec_test';
const month = offerOf('pro-month')!;
const sub = {
  id: 'sub_1',
  customer: 'cus_1',
  status: 'active',
  created: 1000,
  cancel_at_period_end: false,
  cancel_at: null,
  metadata: { player: 'p1', offer: 'pro-month' },
  items: {
    data: [
      {
        current_period_start: 1000,
        current_period_end: 2000,
        price: { id: 'price_m', unit_amount: 500, currency: 'usd' },
      },
    ],
  },
};

function stub(answers: Record<string, any>) {
  const sent: { call: string; form: Record<string, string>; headers: any }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const call = `${init.method} ${u.pathname.replace('/v1', '')}`;
    const form = Object.fromEntries(
      init.body ? new URLSearchParams(String(init.body)) : u.searchParams,
    );
    sent.push({ call, form, headers: init.headers });
    let out = answers[call];
    if (typeof out === 'function') out = out(form);
    return out instanceof Response
      ? out
      : out
        ? Response.json(out)
        : Response.json({ error: { code: 'resource_missing' } }, { status: 404 });
  }) as typeof fetch;
  const p = stripe({
    key: 'sk_test_x',
    secret,
    prices: new Map([['pro-month', 'price_m']]),
    fetcher,
  });
  return { p, sent };
}
const price = {
  active: true,
  currency: 'usd',
  unit_amount: 500,
  recurring: { interval: 'month', interval_count: 1 },
};
const ask = {
  player: 'p1',
  customer: 'cus_1',
  offer: month,
  done: 'https://z/d',
  back: 'https://z/b',
  expires: 5_000_000,
};

it('reads its settings together and refuses live keys for now', () => {
  const env = {
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_WEBHOOK_SECRET: secret,
    STRIPE_PRICES: 'pro-month=price_m',
  };
  expect(stripeFrom({})).toBeNull();
  expect(stripeFrom(env)!.sells(month)).toBe(true);
  expect(() => stripeFrom({ STRIPE_SECRET_KEY: 'sk_test_x' })).toThrow();
  expect(() => stripeFrom({ ...env, STRIPE_PRICES: 'gold=price_m' })).toThrow();
  expect(() => stripeFrom({ ...env, STRIPE_SECRET_KEY: 'sk_live_x' })).toThrow(/draft/);
});

it('opens a Managed Payments checkout only at the shown price', async () => {
  const { p, sent } = stub({
    'GET /prices/price_m': price,
    'POST /checkout/sessions': { id: 'cs_1', url: 'https://checkout.stripe.com/x' },
  });
  expect(await p.checkout(ask)).toEqual({ id: 'cs_1', to: 'https://checkout.stripe.com/x' });
  expect(sent[1].form).toMatchObject({
    mode: 'subscription',
    'managed_payments[enabled]': 'true',
    'line_items[0][price]': 'price_m',
    'subscription_data[metadata][player]': 'p1',
    expires_at: '5000',
  });
  expect(sent[1].headers['stripe-version']).toBe('2025-03-31.basil');

  vi.spyOn(console, 'error').mockImplementation(() => {});
  const wrong = stub({ 'GET /prices/price_m': { ...price, unit_amount: 900 } });
  await expect(wrong.p.checkout(ask)).rejects.toMatchObject({ status: 503 });
  expect(wrong.sent).toHaveLength(1);
  vi.restoreAllMocks();
});

it('reads, lists, and changes subscriptions', async () => {
  const { p, sent } = stub({
    'GET /subscriptions/sub_1': sub,
    'POST /subscriptions/sub_1': { ...sub, cancel_at: 1500 },
    'GET /subscriptions': (f: any) =>
      f.starting_after
        ? { data: [{ ...sub, id: 'sub_2', status: 'past_due' }], has_more: false }
        : { data: [sub], has_more: true },
    'GET /checkout/sessions/cs_1': { status: 'open' },
    'POST /checkout/sessions/cs_1/expire': { status: 'expired', subscription: null },
  });
  expect(await p.get('sub_1')).toEqual({
    id: 'sub_1',
    customer: 'cus_1',
    player: 'p1',
    offer: month,
    status: 'active',
    created: 1_000_000,
    from: 1_000_000,
    until: 2_000_000,
    renews: true,
  });
  expect(await p.get('sub_9')).toBeNull();
  expect(await p.renew('sub_1', false)).toMatchObject({ renews: false, until: 1_500_000 });
  expect(sent.at(-1)!.form).toEqual({ cancel_at_period_end: 'true' });
  const seen: string[] = [];
  for await (const s of p.live()) seen.push(s.status);
  expect(seen).toEqual(['active', 'late']);
  expect(await p.close('cs_1')).toBeNull();
  await p.end('sub_9');
});

it('reads signed events', () => {
  const { p } = stub({});
  const read = (type: string, object: unknown) => {
    const raw = JSON.stringify({ id: 'evt_1', type, data: { object } });
    return p.event(Buffer.from(raw), { 'stripe-signature': sign(secret, raw) }).news;
  };
  const s = { kind: 'subscription', id: 'sub_1' };
  expect(read('customer.subscription.deleted', sub)).toEqual(s);
  expect(read('checkout.session.completed', { subscription: 'sub_1' })).toEqual(s);
  expect(
    read('invoice.paid', { parent: { subscription_details: { subscription: 'sub_1' } } }),
  ).toEqual(s);
  expect(read('charge.refunded', { id: 'ch_1', refunded: true })).toEqual({
    kind: 'reversed',
    charge: 'ch_1',
    why: 'refund',
  });
  expect(read('charge.refunded', { id: 'ch_1', refunded: false })).toEqual({ kind: 'other' });
  expect(read('charge.dispute.created', { charge: 'ch_1' })).toEqual({
    kind: 'reversed',
    charge: 'ch_1',
    why: 'dispute',
  });

  const old = sign(secret, '{}', Date.now() - 3600_000);
  expect(() => verified(secret, Buffer.from('{}'), { 'stripe-signature': old })).toThrow();
  const rolled = `${sign(secret, '{}')},v1=${'0'.repeat(64)}`;
  expect(verified(secret, Buffer.from('{}'), { 'stripe-signature': rolled })).toEqual({});
});
