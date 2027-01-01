import { afterEach, expect, it, vi } from 'vitest';
import { BILLING_TERMS, offerOf } from 'zolvery/platform';
import { rewrite } from '../auth/testing';
import { billing as billingOf, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { arena } from '../matches/testing';
import { billingFeature, SUBSCRIPTIONS, unready } from '.';
import { type FakeProvider, fakeProvider } from './fake';
import { type News, type PaymentProvider, unavailable } from './provider';
import { BILLING_ON, billingSwitch, flags } from './testing';

type Arena = Awaited<ReturnType<typeof arena>>;
let a: Arena;
let fake: FakeProvider;
let open: Arena | undefined;
const start = async (f = flags, more: Partial<PaymentProvider> = {}, draft?: boolean) => {
  const b = billingFeature((store) => {
    fake = Object.assign(fakeProvider(store), more);
    return fake;
  }, draft);
  a = open = await arena({}, ['ann', 'bob'], [f, b], BILLING_ON);
  await subs().reconcile();
};
afterEach(async () => {
  vi.restoreAllMocks();
  await open?.close();
  open = undefined;
});

const subs = () => a.app.services.get(SUBSCRIPTIONS);
const plan = async (who = 'ann') => billingOf(a.app).plan(a.ids[who]);
const state = async (who = 'ann') => (await a.as(who)('/billing')).body;
const checkout = (who = 'ann', offer = 'pro-month') =>
  a.as(who)('/billing/checkout', { offer, agree: BILLING_TERMS, next: '/play/x' });
const opened = async (who = 'ann') => (await checkout(who)).body.to.split('/').pop() as string;
const post = async ({ raw, headers }: { raw: string; headers: Record<string, string> }) =>
  (await fetch(`${a.url}/api/billing/webhook`, { method: 'POST', body: raw, headers })).status;
const tell = (news: News, event?: string) => post(fake.webhook(news, event));
const changed = (id: string, event?: string) => tell({ kind: 'subscription', id }, event);
const buy = async (who = 'ann') => {
  const { id } = await fake.pay(await opened(who));
  expect(await changed(id)).toBe(200);
  return id;
};
const quiet = () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
};

it('sells a plan and lets the buyer cancel and resume', async () => {
  await start();
  const before = (await a.as(null)('/billing')).body;
  expect(before.offers.map((o: any) => o.id)).toEqual(['pro-month', 'pro-year']);
  expect((await a.as(null)('/billing/checkout', {})).status).toBe(401);
  expect((await checkout('ann', 'max-month')).status).toBe(400);
  expect((await a.as('ann')('/billing/checkout', { offer: 'pro-month' })).status).toBe(400);

  const stale = await opened();
  const id = await buy();
  expect(await fake.opened(stale, a.ids.ann)).toBeNull();
  expect(await plan()).toBe('pro');
  expect((await state()).subscription).toMatchObject({ plan: 'pro', cents: 500, renews: true });
  expect((await checkout()).status).toBe(409);

  const off = await a.as('ann')('/billing/renew', { renews: false });
  expect(off.body.subscription.renews).toBe(false);
  expect(await plan()).toBe('pro');
  const on = await a.as('ann')('/billing/renew', { renews: true });
  expect(on.body.subscription.renews).toBe(true);
  expect((await a.as('ann')('/billing/portal', {})).body.to).toBe('/plans?back=1');
  expect((await a.as('bob')('/billing/renew', { renews: false })).status).toBe(404);

  await fake.change(id, { status: 'ended' });
  await changed(id);
  expect(await plan()).toBe('free');
  expect((await state()).subscription).toBeNull();
});

it('takes in a payment when the buyer returns before the webhook', async () => {
  await start();
  await fake.pay(await opened());
  expect((await a.as('ann')('/billing/confirm', {})).body.plan).toBe('pro');
  await fake.pay(await opened('bob'));
  expect((await checkout('bob')).status).toBe(409);
  expect(await plan('bob')).toBe('pro');
});

it('refuses forged events, handles each once, and ignores their order', async () => {
  await start();
  const { id } = await fake.pay(await opened());
  const e = fake.webhook({ kind: 'subscription', id }, 'evt_1');
  expect(await post({ ...e, raw: `${e.raw} ` })).toBe(400);
  expect(await post({ raw: e.raw, headers: {} })).toBe(400);
  expect(await plan()).toBe('free');

  const get = vi.spyOn(fake, 'get');
  expect(await post(e)).toBe(200);
  expect(await post(e)).toBe(200);
  expect(get).toHaveBeenCalledTimes(1);
  expect(await plan()).toBe('pro');

  const early = fake.webhook({ kind: 'subscription', id });
  await fake.change(id, { status: 'ended' });
  await changed(id);
  await post(early);
  expect(await plan()).toBe('free');
});

it('retries an event that failed', async () => {
  await start();
  const { id } = await fake.pay(await opened());
  vi.spyOn(fake, 'get').mockRejectedValueOnce(unavailable());
  expect(await changed(id, 'evt_2')).toBe(503);
  expect(await changed(id, 'evt_2')).toBe(200);
  expect(await plan()).toBe('pro');
});

it('keeps a late renewal only through the grace period', async () => {
  await start();
  const id = await buy();
  const { until } = (await fake.get(id))!;
  await fake.change(id, { status: 'late', from: until, until: until + 30 * 86_400_000 });
  await changed(id);
  expect((await state()).subscription).toMatchObject({ status: 'late', until });
  expect(await a.app.store.get('SELECT until FROM billing_grants')).toEqual({
    until: until + BUDGET.billing.graceMs,
  });
});

it('ends a subscription that was refunded or disputed', async () => {
  await start();
  const id = await buy();
  const customer = `cus_${a.ids.ann}`;
  await tell({
    kind: 'reversed',
    charge: await fake.charged(customer, Date.now() - 86_400_000),
    why: 'refund',
  });
  expect(await plan()).toBe('pro');
  await tell({ kind: 'reversed', charge: await fake.charged(customer), why: 'refund' });
  expect(await plan()).toBe('free');
  expect((await fake.get(id))!.status).toBe('ended');

  await buy('bob');
  await tell({ kind: 'reversed', charge: await fake.charged(`cus_${a.ids.bob}`), why: 'dispute' });
  expect(await plan('bob')).toBe('free');
  expect(await a.app.store.all('SELECT why FROM billing_subscriptions ORDER BY why')).toEqual([
    { why: 'dispute' },
    { why: 'refund' },
  ]);
});

it('ends a duplicate subscription', async () => {
  await start();
  quiet();
  const first = await buy();
  const { id: second } = await fake.checkout({
    player: a.ids.ann,
    customer: `cus_${a.ids.ann}`,
    offer: offerOf('pro-year')!,
    done: 'http://x/',
    back: 'http://x/',
    expires: Date.now() + 1000,
  });
  const { id } = await fake.pay(second);
  await fake.change(id, { created: Date.now() + 1000 });
  await changed(id);
  expect((await fake.get(id))!.status).toBe('ended');
  expect((await fake.get(first))!.status).toBe('active');
  expect(await plan()).toBe('pro');
});

it('reconciles after lost events and a restored backup', async () => {
  await start();
  const { id } = await fake.pay(await opened());
  await a.app.store.run('DELETE FROM billing_customers');
  await subs().reconcile();
  expect(await plan()).toBe('pro');
  await rewrite(a, 'DELETE FROM billing_grants');
  await subs().reconcile();
  expect(await plan()).toBe('pro');
  await fake.change(id, { status: 'ended' });
  await subs().reconcile();
  expect(await plan()).toBe('free');
});

it('leaves subscriptions of unknown accounts alone', async () => {
  await start();
  quiet();
  const id = await buy();
  await fake.change(id, { customer: 'cus_other', player: 'nobody' });
  await rewrite(a, 'DELETE FROM billing_subscriptions');
  await subs().reconcile();
  expect((await fake.get(id))!.status).toBe('active');
});

it('cancels when the account is deleted and retries until it works', async () => {
  await start();
  quiet();
  const id = await buy();
  vi.spyOn(fake, 'end').mockRejectedValueOnce(unavailable());
  await a.remove('ann');
  await subs().pay();
  await subs().pay();
  expect((await fake.get(id))!.status).toBe('ended');
  expect(await a.app.store.get('SELECT player, why, terms FROM billing_subscriptions')).toEqual({
    player: null,
    why: 'deleted',
    terms: BILLING_TERMS,
  });
  expect(await a.app.store.all('SELECT * FROM billing_owed')).toEqual([]);

  // Paid just as the account went away.
  const { id: late } = await fake.pay(await opened('bob'));
  await a.remove('bob');
  await changed(late);
  await subs().pay();
  expect((await fake.get(late))!.status).toBe('ended');
});

it('lets moderators give and take back plans', async () => {
  await start();
  const at = `/billing/gifts/${a.ids.ann}`;
  expect((await a.as('ann')(at, { plan: 'pro' })).status).toBe(403);
  expect((await a.as('mod')(at, { plan: 'pro', days: 0 })).status).toBe(400);
  expect((await a.as('mod')(at, { plan: 'pro', days: 30 })).body.gifts).toHaveLength(1);
  expect((await state()).gift.plan).toBe('pro');
  expect((await a.as('mod')('/billing/gifts')).body.gifts[0].name).toBe('Ann');
  await a.as('mod')(at, { plan: null });
  expect(await plan()).toBe('free');
});

it('lets a hidden player cancel but not buy', async () => {
  await start();
  await buy();
  await a.app.services.get(PLAYERS).setHidden(a.ids.ann, true);
  expect((await a.as('ann')('/billing/renew', { renews: false })).status).toBe(200);
  expect((await a.as('ann')('/billing/renew', { renews: true })).status).toBe(403);
});

it('looks after subscriptions while paid plans are off', async () => {
  const s = billingSwitch();
  await start(s.flags);
  await s.on();
  const id = await buy();
  const other = await buy('bob');
  await s.off();

  expect((await a.as('ann')('/session')).body.actor).toMatchObject({ subscribed: true });
  expect(await plan()).toBe('free');
  expect(billingOf(a.app).disclosed((await a.app.services.get(PLAYERS).get(a.ids.mod))!)).toBe(
    true,
  );
  expect(await state()).toMatchObject({ off: true, offers: [], subscription: { plan: 'pro' } });
  expect((await checkout()).status).toBe(404);
  expect((await a.as('ann')('/billing/portal', {})).status).toBe(200);
  expect((await a.as('ann')('/billing/confirm', {})).status).toBe(200);
  const off = await a.as('ann')('/billing/renew', { renews: false });
  expect(off.body.subscription.renews).toBe(false);
  expect((await a.as('ann')('/billing/renew', { renews: true })).status).toBe(403);

  await rewrite(a, 'DELETE FROM billing_grants');
  await subs().reconcile();
  expect(await a.app.store.all('SELECT 1 FROM billing_grants')).toHaveLength(2);
  await tell({ kind: 'reversed', charge: await fake.charged(`cus_${a.ids.bob}`), why: 'refund' });
  expect((await fake.get(other))!.status).toBe('ended');
  expect((await a.as('bob')('/billing')).status).toBe(404);

  await a.remove('ann');
  await subs().pay();
  expect((await fake.get(id))!.status).toBe('ended');
  expect(billingOf(a.app).disclosed((await a.app.services.get(PLAYERS).get(a.ids.mod))!)).toBe(
    false,
  );
});

it('takes real money only once paid plans are on for everyone', async () => {
  const s = billingSwitch();
  await start(s.flags, { real: true }, false);
  await s.only(a.ids.ann);
  expect((await state()).offers).toEqual([]);
  expect((await checkout()).status).toBe(503);
  await s.on();
  expect((await state()).offers).toHaveLength(2);
  await buy();
  expect(await plan()).toBe('pro');
});

it('opens to everyone in production only with live payments and final terms', async () => {
  const s = billingSwitch();
  await s.on();
  const b = billingFeature((store) => (fake = fakeProvider(store)), false);
  const production = {
    ...b,
    setup: (app: typeof a.app) => b.setup({ ...app, config: { ...app.config, dev: false } }),
  };
  a = open = await arena({}, ['ann'], [s.flags, production]);
  expect(billingOf(a.app).enabled).toBe(false);
  expect((await a.as('mod')('/flags')).body.flags[0]).toMatchObject({
    mode: 'off',
    refused: expect.stringContaining('live Stripe'),
  });
  await s.only(a.ids.ann);
  expect((await state()).offers).toHaveLength(2);

  expect(unready(null, false)).toContain('live Stripe');
  expect(unready({ ...fake, real: true }, true)).toContain('terms');
  expect(unready({ ...fake, real: true }, false)).toBeNull();
});
