import { afterEach, expect, it } from 'vitest';
import { BILLING_TERMS } from 'zolvery/platform';
import { auth, signIn } from '../auth/testing';
import { billing as billingOf, PLAYERS } from '../core/app';
import { BUDGET } from '../core/config';
import { testStore } from '../core/db/teststore';
import { insertRows } from '../core/store';
import { testServer } from '../core/testing';
import { billingFeature, SUBSCRIPTIONS } from '.';
import { type FakeProvider, fakeProvider } from './fake';
import { createGrants } from './grants';
import { BILLING_ON, billingSwitch, flags } from './testing';

const batch = BUDGET.db.batchRows;
let s: Awaited<ReturnType<typeof testServer>>;
let fake: FakeProvider;
let sent: string[] = [];
afterEach(async () => {
  BUDGET.db.batchRows = batch;
  await s?.close();
});

async function start(f = flags) {
  const feature = billingFeature((store) => (fake = fakeProvider(store)));
  s = await testServer([auth, f, feature], {
    env: BILLING_ON,
    db: { queue: false, onQuery: (q) => void sent.push(q) },
  });
  const subs = s.app.services.get(SUBSCRIPTIONS);
  await subs.reconcile();
  const a = await signIn(s, 'ada');
  const me = async () => (await s.call('/api/session', undefined, a.headers)).body.actor;
  const buy = async () => {
    const { to } = (
      await s.call('/api/billing/checkout', { offer: 'pro-month', agree: BILLING_TERMS }, a.headers)
    ).body;
    const { id } = await fake.pay(to.split('/').pop());
    await subs.sync(id);
    return id;
  };
  return { a, me, buy, subs, b: billingOf(s.app) };
}

it('answers a returning player’s plan from memory and follows every change', async () => {
  const { a, me, b } = await start();
  await me();
  sent = [];
  expect((await me()).plan).toBe('free');
  expect(await b.plan(a.id)).toBe('free');
  expect(sent).toEqual([]);

  const id = await b.grant({ player: a.id, plan: 'pro', source: 's', ref: 'r' });
  expect((await me()).plan).toBe('pro');
  const other = await signIn(s, 'bob');
  expect(await b.plan(other.id)).toBe('free');
  await b.grant({ player: other.id, plan: 'pro', source: 's', ref: 'r' });
  expect((await me()).plan).toBe('free');
  expect(await b.plan(other.id)).toBe('pro');
  await b.revoke(id);
  expect(await b.plan(other.id)).toBe('free');
});

it('remembers who subscribes while paid plans are off', async () => {
  const sw = billingSwitch();
  await sw.on();
  const { a, me, buy, subs } = await start(sw.flags);
  const id = await buy();
  // Keeps another subscription live, so each player's own is asked for.
  const bob = await signIn(s, 'bob');
  const { to } = (
    await s.call('/api/billing/checkout', { offer: 'pro-month', agree: BILLING_TERMS }, bob.headers)
  ).body;
  await subs.sync((await fake.pay(to.split('/').pop())).id);
  await sw.off();
  expect((await me()).subscribed).toBe(true);
  sent = [];
  expect((await me()).subscribed).toBe(true);
  expect(sent).toEqual([]);
  await fake.change(id, { status: 'ended' });
  await subs.sync(id);
  expect((await me()).subscribed).toBeUndefined();
  expect(await subs.has(a.id)).toBe(false);
});

it('clears old billing events in batches', async () => {
  const { subs } = await start();
  BUDGET.db.batchRows = 4;
  await insertRows(s.app.store, 'billing_events', [
    ...Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, at: 1 })),
    { id: 'fresh', at: Date.now() },
  ]);
  sent = [];
  await subs.reconcile();
  expect(await s.app.store.all('SELECT id FROM billing_events')).toEqual([{ id: 'fresh' }]);
  expect(sent.filter((q) => q.startsWith('DELETE FROM billing_events')).length).toBeGreaterThan(2);
});

it('gives concurrent grants of one name a single id', async () => {
  const { a } = await start();
  const db = await testStore(':memory:', { queue: false });
  try {
    await db.migrate('billing', billingFeature().migrations!);
    const g = createGrants(db, s.app.services.get(PLAYERS));
    const ids = await Promise.all(
      (['pro', 'max', 'pro'] as const).map((plan) =>
        g.service.grant({ player: a.id, plan, source: 's', ref: 'r' }),
      ),
    );
    expect(new Set(ids).size).toBe(1);
    const gone = await Promise.all([g.service.revoke(ids[0]), g.service.revoke(ids[0])]);
    expect(gone.filter(Boolean)).toHaveLength(1);
  } finally {
    await db.close();
  }
});
