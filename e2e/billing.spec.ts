import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer } from './billing-server';
import { nativeApp } from './native-app';
import { signIn, unique } from './people';

test('paid plans are off by default', async ({ page, request }) => {
  expect((await (await request.get('/api/session')).json()).actor.plan).toBeUndefined();
  expect((await request.get('/api/billing')).status()).toBe(404);
  await page.goto('/plans');
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
});

test.describe('with billing on', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  test.beforeAll(async () => {
    s = await billingServer();
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }) => {
    context = await browser.newContext({ baseURL: s.url });
    page = await context.newPage();
  });
  test.afterEach(() => context.close());

  const plan = async () => (await (await context.request.get('/api/session')).json()).actor.plan;
  const button = (name: string | RegExp) => page.getByRole('button', { name });

  test('a player can be given a plan', async () => {
    await signIn(context.request, unique('pay'));
    expect(await plan()).toBe('free');
    await s.subscribe(context.request);
    expect(await plan()).toBe('pro');
    await page.goto('/plans');
    await expect(page.getByText('given to you at no charge')).toBeVisible();
  });

  test('subscribes, cancels, and resumes @phone', async () => {
    await signIn(context.request, unique('pay'));
    await page.goto('/account');
    await page.getByRole('link', { name: /Plan\s*Free/ }).click();
    await button(/^Yearly/).click();
    await expect(page.getByRole('region', { name: 'Zolvery Pro' })).toContainText('$50 a year');
    await button('Get Pro').click();
    await expect(page.getByText('renews automatically every year')).toBeVisible();
    await button('Continue to payment').click();
    await expect(page.getByRole('alert')).toContainText('Tick the box');
    await page.getByRole('checkbox').check();
    await button('Continue to payment').click();
    await button('Pay $50').click();

    await expect(page.getByRole('heading', { name: 'You have Zolvery Pro' })).toBeVisible();
    await expect(page.getByText('Thank you')).toBeVisible();
    expect(await plan()).toBe('pro');
    await button('Cancel subscription').click();
    await button('Cancel subscription').click();
    await expect(page.getByText('You cancelled.')).toBeVisible();
    await button('Resume for $50 a year').click();
    await expect(button('Cancel subscription')).toBeVisible();

    await page.getByRole('link', { name: 'Account', exact: true }).click();
    await expect(page.getByRole('link', { name: /Plan\s*Pro/ })).toBeVisible();
    await button('Delete account').click();
    await expect(page.getByText('Your Pro plan ends right away.')).toBeVisible();
  });

  test('asks visitors to sign in and shows failures', async () => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Zolvery Pro' }).click();
    await expect(page.getByRole('link', { name: 'Sign in to get Pro' })).toHaveAttribute(
      'href',
      '/signin?next=%2Fplans',
    );
    await signIn(context.request, unique('pay'));
    await page.route('**/api/billing/checkout', (r) =>
      r.fulfill({ status: 503, json: { error: "Payments aren't available right now." } }),
    );
    await page.reload();
    await button('Get Pro').click();
    await page.getByRole('checkbox').check();
    await button('Continue to payment').click();
    await expect(page.getByRole('alert')).toContainText("Payments aren't available");
    await page.goto('/plans/terms');
    await expect(page.getByText('These terms are a draft')).toBeVisible();
  });

  test('sells nothing inside the Android app @phone', async () => {
    await signIn(context.request, unique('pay'));
    await page.goto('/?shell=android');
    await expect(page.getByRole('link', { name: 'Terms' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Zolvery Pro' })).toHaveCount(0);
    await page.goto('/plans');
    await expect(page.getByText("can't be bought in this app")).toBeVisible();
    await expect(page.getByText('$5')).toHaveCount(0);
    await page.goto('/account');
    await expect(page.getByRole('link', { name: 'View public profile' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Plan/ })).toHaveCount(0);

    // A notification opens a new window of the app without the app's mark.
    const opened = await context.newPage();
    await opened.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => real(q === '(display-mode: standalone)' ? 'all' : q);
    });
    await opened.goto('/plans?shell=alert');
    await expect(opened.getByText("can't be bought in this app")).toBeVisible();
  });

  test('sells nothing inside the iOS app', async () => {
    await signIn(context.request, unique('pay'));
    await nativeApp(page, s.url, 'app');
    const offers = page.locator('a[href^="/plans"]');
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Terms' })).toBeVisible();
    await expect(offers).toHaveCount(0);
    await page.goto('/account');
    await expect(page.getByRole('link', { name: 'View public profile' })).toBeVisible();
    await expect(offers).toHaveCount(0);
    await page.goto('/play/chess?mode=online');
    await expect(page.locator('.upgrade').first()).toBeVisible();
    await expect(offers).toHaveCount(0);
    await page.goto('/plans');
    await expect(page.getByText("can't be bought in this app")).toBeVisible();
    await expect(page.getByText(/\$\d/)).toHaveCount(0);
    await expect(button(/payment|Pay/)).toHaveCount(0);
  });

  test('moderators give and take back plans', async ({ browser }) => {
    await signIn(context.request, unique('pay'));
    const { actor } = await (await context.request.get('/api/session')).json();
    const mod = await browser.newContext({ baseURL: s.url });
    const m = await mod.newPage();
    await signIn(mod.request, 'e2e-mod');
    await m.goto(`/players/${actor.id}`);
    await m.getByRole('button', { name: 'Give Pro' }).click();
    await expect(m.getByRole('button', { name: 'Take back' })).toBeVisible();
    expect(await plan()).toBe('pro');
    await m.goto('/moderation/settings');
    await expect(m.getByRole('article', { name: 'Flag zolvery-billing' })).toContainText(
      'On for everyone',
    );
    await m.getByRole('button', { name: `Take back ${actor.name}'s plan` }).click();
    await expect.poll(plan).toBe('free');
    await mod.close();
  });
});

test('a subscriber can still cancel after billing is switched off', async ({ browser }) => {
  const s = await billingServer();
  const context = await browser.newContext({ baseURL: s.url });
  try {
    const page = await context.newPage();
    const button = (name: string | RegExp) => page.getByRole('button', { name });
    await signIn(context.request, unique('pay'));
    await page.goto('/plans');
    await button('Get Pro').click();
    await page.getByRole('checkbox').check();
    await button('Continue to payment').click();
    await button(/^Pay \$/).click();
    await expect(page.getByRole('heading', { name: 'You have Zolvery Pro' })).toBeVisible();

    await s.restart({ ZOLVERY_FLAGS: '' });
    await page.goto('/account');
    await page.getByRole('link', { name: /Plan\s*Subscription/ }).click();
    await expect(page.getByText('Paid plans are switched off for now')).toBeVisible();
    await button('Cancel subscription').click();
    await button('Cancel subscription').click();
    await expect(page.getByText("You cancelled and won't be charged again.")).toBeVisible();
    await expect(button(/Resume/)).toHaveCount(0);

    await page.goto('/account');
    await button('Delete account').click();
    await expect(page.getByText('Your subscription ends right away.')).toBeVisible();

    await context.clearCookies();
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: 'Paid plans' })).toBeVisible();
  } finally {
    await context.close();
    await s.close();
  }
});
