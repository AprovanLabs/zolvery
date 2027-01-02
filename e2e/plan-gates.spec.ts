import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { billingServer, planConfig } from './billing-server';
import { fits, signIn, unique } from './people';

let s: Awaited<ReturnType<typeof billingServer>>;
let context: BrowserContext;
let page: Page;
test.beforeAll(async () => {
  s = await billingServer({
    ZOLVERY_FLAGS: 'zolvery-billing,zolvery-matchmaking',
    ...planConfig({
      features: { 'game.offline': 'pro', 'table.seek': 'pro' },
      limits: { dailyGames: { free: 2 }, archiveDays: { free: 3 } },
    }),
  });
});
test.afterAll(() => s?.close());
test.beforeEach(async ({ browser }) => {
  context = await browser.newContext({ baseURL: s.url, serviceWorkers: 'allow' });
  page = await context.newPage();
});
test.afterEach(() => context.close());

const frame = () => page.locator('.game-frame[data-ready]');
const capped = () => page.getByRole('heading', { name: "That's all for today" });
const play = async (slug: string) => {
  await page.goto(`/play/${slug}?mode=local`);
  await expect(frame()).toBeVisible();
};

for (const member of [true, false])
  test(`caps the different games ${member ? 'an account' : 'a visitor'} plays in a day @phone`, async () => {
    if (member) await signIn(context.request, unique('cap'));
    await play('tic-tac-toe');
    await play('reversi');
    await play('tic-tac-toe');
    await page.goto('/play/checkers?mode=local');
    await expect(capped()).toBeVisible();
    await expect(page.getByText("You've played 2 different games today.")).toBeVisible();
    await expect(page.getByText('With Zolvery Pro, you can play as many games')).toBeVisible();
    expect(await fits(page)).toBe(true);
    await page.getByRole('link', { name: 'See Pro' }).click();
    await expect(page).toHaveURL(/\/plans/);
    if (!member) return;
    await s.subscribe(context.request);
    await play('checkers');
  });

test('uses the configured number of free past days', async () => {
  await signIn(context.request, unique('arc'));
  await page.goto('/archive/crossword');
  await expect(page.getByText('The last 3 days are free to play.')).toBeVisible();
});

test('keeps finding players for the plan that includes it', async () => {
  await signIn(context.request, unique('seek'));
  await page.goto('/find-players');
  await expect(page.getByText('Finding players comes with Zolvery Pro.')).toBeVisible();
  await s.subscribe(context.request);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Find someone to play with' })).toBeVisible();
});

test('keeps offline play for the plan that includes it', async () => {
  await signIn(context.request, unique('off'));
  await page.goto('/play/chess');
  await page.getByRole('button', { name: 'Save offline' }).click();
  const ask = page.getByRole('dialog', { name: 'Play offline' });
  await expect(ask.getByRole('link', { name: 'See Pro' })).toBeVisible();
  await page.goto('/offline');
  await expect(page.getByText('Offline play comes with Zolvery Pro.')).toBeVisible();

  await s.subscribe(context.request);
  await page.goto('/play/chess');
  await page.getByRole('button', { name: 'Save offline' }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();

  await s.subscribe(context.request, 'free');
  await page.goto('/offline');
  await expect(page.getByText('Offline play comes with Zolvery Pro.')).toBeVisible();
  await context.setOffline(true);
  await page.goto('/play/chess');
  await expect(page.getByText('Connect to the internet to keep playing.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByText('Connect to the internet to keep playing.')).toBeVisible();
  await context.setOffline(false);
});

test('leaves these gates out of app store builds', async () => {
  await signIn(context.request, unique('app'));
  await page.goto('/?shell=android');
  await play('tic-tac-toe');
  await play('reversi');
  await play('checkers');
  await page.goto('/offline');
  await expect(page.getByText('These games work without a connection')).toBeVisible();
});

test('shows moderators the settings in force', async () => {
  await signIn(context.request, 'e2e-mod');
  await page.goto('/moderation/settings');
  const c = page.getByRole('article', { name: 'Setting zolvery-plans' });
  await expect(c).toContainText('Custom');
  await c.getByText('Show settings').click();
  await expect(c.getByText('"dailyGames"')).toBeVisible();
});
