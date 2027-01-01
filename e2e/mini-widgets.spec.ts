import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  request,
  test,
} from '@playwright/test';
import { billingServer } from './billing-server';
import { fits, signIn, unique } from './people';

test.describe('mini games in widgets', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  test.beforeAll(async () => {
    s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-mini-mode,zolvery-widget-matches' });
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }) => {
    context = await browser.newContext({ baseURL: s.url });
    page = await context.newPage();
  });
  test.afterEach(() => context.close());

  const widget = () => page.locator('section.widget');
  const status = () => widget().getByRole('status');
  const cards = () => widget().getByRole('button', { name: / of (hearts|clubs|spades|diamonds)/ });
  const trick = (n: number) => widget().getByRole('img', { name: new RegExp(`trick ${n} of`) });
  const post = async (who: APIRequestContext, path: string, data: object = {}) =>
    (await who.post(`/api${path}`, { data })).json();

  test('plays a card game against the computer @phone', async () => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/widget/carryover');
    await expect(status()).toContainText('Your turn');
    await expect(widget()).not.toHaveAttribute('aria-busy', 'true');
    await expect(widget().locator('.widget-bar')).toHaveCount(0);
    expect(await fits(page)).toBe(true);
    expect(
      await widget()
        .locator('img')
        .evaluate((i: HTMLImageElement) => i.naturalWidth),
    ).toBeGreaterThan(0);

    await expect(trick(1)).toBeAttached();
    await cards().first().click();
    await expect(trick(2)).toBeAttached();
    await expect(cards().first()).toBeEnabled();
    await page.reload();
    await expect(trick(2)).toBeAttached();
    await expect(cards().first()).toBeEnabled();

    let fail = 503;
    await page.route('**/api/widgets/carryover', (route) =>
      fail
        ? route.fulfill({ status: fail, json: { error: 'Busy for a moment' } })
        : route.fallback(),
    );
    await cards().first().click();
    await expect(status()).toContainText('Busy for a moment');
    await expect(widget().locator('.widget-trouble')).toHaveText('Try again soon');
    fail = 0;
    await widget().getByRole('button', { name: 'New game' }).click();
    await expect(trick(1)).toBeAttached();
    await expect(widget().locator('.widget-trouble')).toHaveCount(0);

    fail = 422;
    await cards().first().click();
    await expect(widget().locator('.widget-trouble')).toContainText('Game stopped');
    fail = 0;
    await widget().getByRole('button', { name: 'Start over' }).press('Enter');
    await expect(trick(1)).toBeAttached();

    await widget().getByRole('link', { name: 'Choose a game' }).click();
    await page.locator('a[href="/widget/pick/tic-tac-toe"]').click();
    await expect(widget().locator('.widget-cells button')).toHaveCount(9);
    await widget().getByRole('link', { name: 'Choose a game' }).click();
    await page.locator('a[href="/widget/pick/carryover"]').click();
    await widget()
      .getByRole('link', { name: /^Open Carryover/ })
      .click();
    await expect(page).toHaveURL(/\/play\/carryover/);
    expect(errors).toEqual([]);

    await page.goto('/privacy');
    await expect(page.getByText('in the Apple Watch app')).toBeVisible();
  });

  test('plays a match with a friend', async () => {
    const other = await request.newContext({
      baseURL: s.url,
      extraHTTPHeaders: { 'x-zolvery-widget': '3' },
    });
    const bo = unique('bo');
    await signIn(other, bo);
    await signIn(context.request, unique('ada'));
    const t = await post(context.request, '/tables', { game: 'carryover', pace: 'unhurried' });
    const on = await post(other, `/tables/${t.id}/join`);
    const entry = `_table_${t.id}`;
    const theirs = async () => {
      const now = await post(other, `/widgets/${entry}`);
      const spot = now.stage.spots.find((x: { cell?: number }) => x.cell !== undefined);
      if (spot) await post(other, `/widgets/${entry}`, { token: now.token, cell: spot.cell });
    };

    await theirs();
    await page.goto(`/widget/${entry}`);
    await expect(status()).toContainText(`Your turn against ${bo}`);
    await expect(trick(1)).toBeAttached();
    await cards().first().click();
    await expect(status()).toContainText(`Waiting for ${bo}`);
    await theirs();
    await theirs();
    await page.reload();
    await expect(trick(2)).toBeAttached();

    await post(other, `/tables/${t.id}/forfeit`, { match: on.match.id });
    await page.reload();
    await expect(status()).toContainText('You won');
    await widget().getByRole('button', { name: 'Rematch' }).click();
    await expect(status()).toContainText('Waiting for a rematch');
    await widget()
      .getByRole('link', { name: /^Open Carryover/ })
      .click();
    await expect(page).toHaveURL(new RegExp(`/table/${t.id}`));
    await other.dispose();
  });
});
