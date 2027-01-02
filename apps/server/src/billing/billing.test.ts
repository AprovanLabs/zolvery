import { afterEach, expect, it } from 'vitest';
import {
  type Actor,
  allowance,
  BILLING_TERMS,
  billingOn,
  can,
  ENTITLEMENT_IDS,
  GUEST,
  needsPlan,
  OFFERS,
  PAID_PLANS,
  planIncludes,
  plansOnSale,
} from 'zolvery/platform';
import { billing as billingOf, defineFeature, PLAYERS } from '../core/app';
import { arena } from '../matches/testing';
import { createGrants } from './grants';
import { BILLING_ON, billing, billingSwitch, flags, subscribe } from './testing';

const every = ENTITLEMENT_IDS;
const all = every.filter((e) => !planIncludes('free', e));
const ann: Actor = { id: 'a', name: 'Ann', maker: false, moderator: false };
const guest: Actor = { ...ann, guest: { until: 1 } };

const gated = defineFeature({
  name: 'gated',
  setup: (app) => app.route('GET /api/gated', () => ({ ok: true }), { allow: 'table.private' }),
});

type Arena = Awaited<ReturnType<typeof arena>>;
let a: Arena;
let open: Arena | undefined;
const start = async (env?: NodeJS.ProcessEnv, f = flags) => {
  a = open = await arena({}, ['ann', 'bob'], [f, billing, gated], env);
  return billingOf(a.app);
};
afterEach(async () => {
  await open?.close();
  open = undefined;
});

it('holds nothing back while billing is off', async () => {
  for (const e of every)
    for (const who of [GUEST, guest, ann]) {
      expect(can(who, e)).toBe(true);
      expect(needsPlan(who, e)).toBe(false);
    }
  expect(allowance(ann, 'table.matches')).toBeNull();
  const b = await start();
  expect(b.enabled).toBe(false);
  const { actor } = (await a.as('ann')('/session')).body;
  expect(billingOn(actor)).toBe(false);
  expect((await a.as('ann')('/gated')).status).toBe(200);
  expect((await a.as('ann')('/dev/plan', { plan: 'pro' })).status).toBe(404);
});

it('opens entitlements to accounts with a paid plan', () => {
  for (const e of all) {
    expect(can({ ...ann, plan: 'free' }, e)).toBe(false);
    expect(needsPlan({ ...ann, plan: 'free' }, e)).toBe(true);
    expect(needsPlan({ ...GUEST, plan: 'free' }, e)).toBe(true);
    const plan = PAID_PLANS.find((p) => planIncludes(p, e))!;
    expect(can({ ...ann, plan, terms: { version: 1 } }, e)).toBe(true);
    expect(can({ ...ann, plan: 'max' }, e)).toBe(true);
    expect(needsPlan({ ...ann, plan }, e)).toBe(false);
    expect(can({ ...guest, plan: 'pro' }, e)).toBe(false);
    expect(can({ ...ann, plan: 'pro', hidden: true }, e)).toBe(false);
    expect(needsPlan({ ...ann, plan: 'free', hidden: true }, e)).toBe(false);
  }
  expect(needsPlan({ ...ann, plan: 'free' }, 'moderate')).toBe(false);
  expect(allowance({ plan: 'pro' }, 'table.matches')).toBeGreaterThan(
    allowance({ plan: 'free' }, 'table.matches')!,
  );
});

it('sells plans only to accounts that hold none', () => {
  const free = {
    plan: 'free' as const,
    offers: [...OFFERS],
    subscription: null,
    gift: null,
    portal: false,
  };
  expect(plansOnSale(free)).toEqual(['pro', 'max']);
  expect(plansOnSale({ ...free, offers: OFFERS.filter((o) => o.plan === 'max') })).toEqual(['max']);
  expect(plansOnSale({ ...free, offers: [] })).toEqual([]);
  expect(plansOnSale({ ...free, plan: 'pro' })).toEqual([]);
  expect(plansOnSale({ ...free, off: true })).toEqual([]);
  const late = {
    plan: 'pro',
    interval: 'month',
    cents: 500,
    status: 'late',
    until: 0,
    renews: true,
  } as const;
  expect(plansOnSale({ ...free, subscription: late })).toEqual([]);
});

it('carries the plan on every actor', async () => {
  const b = await start(BILLING_ON);
  const heard: string[] = [];
  b.onChange(async (p) => {
    heard.push(p);
  });
  expect((await a.as(null)('/session')).body.actor.plan).toBe('free');
  expect((await a.as('mod')('/session')).body.actor.plan).toBe('free');
  expect(await a.as('ann')('/gated')).toMatchObject({
    status: 403,
    body: { code: 'plan', entitlement: 'table.private' },
  });
  expect((await a.as(null)('/gated')).status).toBe(401);

  const id = await subscribe(a, a.ids.ann);
  expect((await a.as('ann')('/session')).body.actor.plan).toBe('pro');
  expect((await a.app.services.get(PLAYERS).get(a.ids.ann))?.plan).toBe('pro');
  expect((await a.as('ann')('/gated')).status).toBe(200);
  const more = await subscribe(a, a.ids.ann, 'max');
  expect(await b.plan(a.ids.ann)).toBe('max');
  expect(await b.revoke(more)).toBe(true);
  expect(await b.revoke(more)).toBe(false);
  expect(await b.plan(a.ids.ann)).toBe('pro');
  expect(heard).toEqual([a.ids.ann, a.ids.ann, a.ids.ann]);
  await expect(subscribe(a, 'nobody')).rejects.toThrow();

  await a.remove('ann');
  expect(await b.revoke(id)).toBe(false);
});

it('replaces a named grant and ends grants on time', async () => {
  await start(BILLING_ON);
  let t = 1000;
  const g = createGrants(a.app.store, a.app.services.get(PLAYERS), () => t);
  const grant = { player: a.ids.bob, plan: 'pro' as const, source: 's', ref: 'r', until: 2000 };
  const id = await g.service.grant(grant);
  expect(await g.service.grant({ ...grant, plan: 'max' })).toBe(id);
  expect(await g.service.plan(a.ids.bob)).toBe('max');
  const heard: string[] = [];
  g.service.onChange(async (p) => {
    heard.push(p);
  });
  t = 2000;
  expect(await g.service.plan(a.ids.bob)).toBe('free');
  await g.sweep();
  expect(heard).toEqual([a.ids.bob]);
});

it('lets development servers switch plans', async () => {
  await start(BILLING_ON);
  expect((await a.as('bob')('/dev/plan', { plan: 'pro' })).body).toEqual({ plan: 'pro' });
  expect((await a.as('bob')('/dev/plan', { plan: 'free' })).body).toEqual({ plan: 'free' });
  expect((await a.as('bob')('/dev/plan', { plan: 'gold' })).status).toBe(400);
});

it('holds back shared things until paid plans are on for everyone', () => {
  const early: Actor = { ...ann, plan: 'free', preview: true };
  expect(allowance(early, 'archive.days')).toBe(7);
  expect(can(early, 'table.private')).toBe(true);
  expect(needsPlan(early, 'table.private')).toBe(false);
  expect(allowance(early, 'table.matches')).toBeNull();
  expect(allowance(early, 'match.ranked')).not.toBeNull();
});

it('applies paid plans only to those they are on for', async () => {
  const s = billingSwitch();
  const b = await start({}, s.flags);
  const grant = await subscribe(a, a.ids.ann);
  expect(await b.plan(a.ids.ann)).toBe('free');
  expect((await a.as(null)('/billing/checkout', {})).status).toBe(404);
  expect((await a.as('mod')('/billing/gifts')).body.closed).toBe(true);
  expect((await a.as('mod')(`/billing/gifts/${a.ids.ann}`, { plan: 'pro' })).status).toBe(404);

  await s.only(a.ids.ann);
  expect([b.enabled, b.anyone]).toEqual([false, true]);
  expect(await b.plan(a.ids.ann)).toBe('pro');
  const early = (await a.as('ann')('/session')).body;
  expect(early.actor).toMatchObject({ plan: 'pro', preview: true });
  expect(early.flags).toBeUndefined();
  for (const who of ['bob', null]) {
    const seen = (await a.as(who)('/session')).body;
    expect(seen.actor.plan).toBeUndefined();
    expect((await a.as(who)('/billing')).status).toBe(404);
    expect((await a.as(who)('/billing/checkout', {})).status).toBe(404);
  }
  const players = a.app.services.get(PLAYERS);
  expect(b.disclosed((await players.get(a.ids.ann))!)).toBe(true);
  expect(b.disclosed((await players.get(a.ids.bob))!)).toBe(false);
  expect((await a.as('mod')('/billing/gifts')).body.closed).toBeUndefined();
  expect((await a.as('mod')(`/billing/gifts/${a.ids.bob}`)).body.closed).toBe(true);
  expect((await a.as('mod')(`/billing/gifts/${a.ids.bob}`, { plan: 'pro' })).status).toBe(409);
  expect((await a.as('mod')(`/billing/gifts/${a.ids.ann}`, { plan: 'pro' })).status).toBe(200);

  await s.on();
  expect(b.enabled).toBe(true);
  expect((await players.get(a.ids.ann))!.preview).toBeUndefined();
  expect((await players.get(a.ids.bob))!.plan).toBe('free');

  await s.off();
  expect((await players.get(a.ids.ann))!.plan).toBeUndefined();
  expect(await b.revoke(grant)).toBe(true);
  expect((await a.as('mod')(`/billing/gifts/${a.ids.ann}`, { plan: null })).body.gifts).toEqual([]);
});

it('offers pretend checkout in development only with billing on', async () => {
  await start();
  expect((await a.as('ann')('/billing')).status).toBe(404);
  await a.close();
  open = undefined;
  await start(BILLING_ON);
  const { to } = (
    await a.as('ann')('/billing/checkout', { offer: 'pro-year', agree: BILLING_TERMS })
  ).body;
  const at = `/dev/checkout/${to.split('/').pop()}`;
  expect((await a.as('bob')(at)).status).toBe(404);
  expect((await a.as('ann')(at)).body.offer.cents).toBe(5000);
  expect((await a.as('ann')(at, {})).body.to).toBe('/plans?done=1');
  expect((await a.as('ann')('/session')).body.actor.plan).toBe('pro');
});
