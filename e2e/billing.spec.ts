import { expect, test } from '@playwright/test';
import { billingServer } from './billing-server';
import { signIn, unique } from './people';

test('paid plans are off by default', async ({ request }) => {
  expect((await (await request.get('/api/session')).json()).actor.plan).toBeUndefined();
});

test('a player can be given a plan', async ({ browser }) => {
  const s = await billingServer();
  const context = await browser.newContext({ baseURL: s.url });
  try {
    await signIn(context.request, unique('pay'));
    const plan = async () => (await (await context.request.get('/api/session')).json()).actor.plan;
    expect(await plan()).toBe('free');
    await s.subscribe(context.request);
    expect(await plan()).toBe('pro');
  } finally {
    await context.close();
    await s.close();
  }
});
