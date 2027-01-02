import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer, planConfig } from './billing-server';
import { fits, signIn, unique } from './people';

let s: Awaited<ReturnType<typeof billingServer>>;
let context: BrowserContext;
let page: Page;
test.beforeAll(async () => {
  s = await billingServer(
    planConfig({
      tiers: {
        free: { grants: { 'game.offline': false, 'games.daily': 5 } },
        pro: { pitch: 'For the keen.' },
        max: { status: 'soon' },
      },
    }),
  );
});
test.afterAll(() => s?.close());
test.beforeEach(async ({ browser }) => {
  context = await browser.newContext({ baseURL: s.url });
  page = await context.newPage();
});
test.afterEach(() => context.close());

const tier = (name: string) => page.getByRole('region', { name, exact: true });

test('compares the configured plans @phone', async () => {
  await signIn(context.request, unique('plans'));
  await page.goto('/plans');
  await expect(tier('Free')).toContainText('5 games a day');
  await expect(tier('Free')).toContainText('Your plan');
  await expect(tier('Zolvery Pro')).toContainText('Unlimited gameplay');
  await expect(tier('Zolvery Pro')).toContainText('Play offline');
  await expect(tier('Zolvery Pro')).toContainText('For the keen.');
  await expect(tier('Zolvery Max').getByRole('button', { name: 'Coming soon' })).toBeDisabled();
  await expect(page.getByRole('row', { name: /Games a day/ })).toContainText('Unlimited');
  await page.getByText('What counts toward the daily limit?').click();
  await expect(page.getByText('Replaying a game is free')).toBeVisible();
  expect(await fits(page)).toBe(true);

  await page.getByRole('button', { name: 'Get Pro' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Pay $5' }).click();
  await expect(page.getByRole('heading', { name: 'You have Zolvery Pro' })).toBeVisible();
  await expect(page.getByText('Unlimited gameplay')).toBeVisible();
});

test('says when few games are left today', async () => {
  await signIn(context.request, unique('few'));
  for (const g of ['reversi', 'checkers', 'mancala'])
    await context.request.post(`/api/entitlements/games/${g}`, { data: {} });
  await page.goto('/play/chess');
  await expect(page.getByText('You can start 2 more games today.')).toBeVisible();
  await page.getByRole('link', { name: 'See Pro' }).click();
  await expect(tier('Zolvery Pro')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your usage' })).toContainText('3 of 5');
});

test('previews plans in an internal build without selling', async () => {
  await signIn(context.request, unique('int'));
  await page.goto('/plans?shell=android&channel=internal');
  await expect(tier('Zolvery Pro').getByRole('button', { name: 'Preview only' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Get Pro' })).toHaveCount(0);
});
