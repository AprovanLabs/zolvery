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

test.describe('matches in widgets', () => {
  let s: Awaited<ReturnType<typeof billingServer>>;
  let context: BrowserContext;
  let page: Page;
  let other: APIRequestContext;
  let bo: string;
  test.beforeAll(async () => {
    s = await billingServer({ ZOLVERY_FLAGS: 'zolvery-widget-matches' });
  });
  test.afterAll(() => s?.close());
  test.beforeEach(async ({ browser }) => {
    context = await browser.newContext({ baseURL: s.url });
    page = await context.newPage();
    other = await request.newContext({ baseURL: s.url });
    bo = unique('bo');
    await signIn(other, bo);
  });
  test.afterEach(async () => {
    await context.close();
    await other.dispose();
  });

  const post = async (who: APIRequestContext, path: string, data: object = {}) =>
    (await who.post(`/api${path}`, { data })).json();
  const start = async (game: string, more: object = {}) => {
    const t = await post(context.request, '/tables', { game, pace: 'unhurried', ...more });
    const on = await post(other, `/tables/${t.id}/join`);
    expect(on.match?.id).toBeTruthy();
    return { id: t.id as string, match: on.match.id as string };
  };
  /** Lets the other player move until it is this one's turn. */
  const myTurn = async (id: string, move: unknown[]) => {
    const t = await (await other.get(`/api/tables/${id}`)).json();
    const o = t.match.observation;
    if (o.turn.includes(o.me))
      expect((await post(other, `/matches/${t.match.id}/moves`, { move, seq: o.seq })).ok).toBe(
        true,
      );
  };
  const widget = () => page.locator('section.widget');
  const status = () => widget().getByRole('status');
  const words = () => widget().locator('.widget-middle');

  test('plays a match from the widget @phone', async () => {
    await page.goto('/widget/_latest');
    await expect(page.getByText('Play friends here')).toBeVisible();

    await signIn(context.request, unique('ada'));
    await page.goto('/widget');
    await expect(page.getByText('No games going')).toBeVisible();
    await page.getByRole('link', { name: 'Choose another game' }).click();
    await expect(page.locator('a[href="/widget/pick/_latest"]')).toContainText('Latest game');

    const t = await start('tic-tac-toe');
    await myTurn(t.id, ['mark', 8]);
    await page.goto('/widget/_latest');
    await expect(status()).toContainText(`Your turn against ${bo}`);
    await expect(words()).toContainText('vs bo');
    await expect(widget().locator('.widget-ring img')).toHaveCount(2);
    expect(await fits(page)).toBe(true);

    await widget().locator('.widget-cells button').nth(4).click();
    await expect(status()).toContainText(`Waiting for ${bo}`);

    await myTurn(t.id, ['mark', 7]);
    await page.reload();
    await expect(status()).toContainText(`Your turn against ${bo}`);

    await post(other, `/tables/${t.id}/forfeit`, { match: t.match });
    await page.reload();
    await expect(words()).toHaveText('You won');
    await widget().getByRole('button', { name: 'Rematch' }).click();
    await expect(status()).toContainText('Waiting for a rematch');
    await expect(words()).toHaveText('Rematch asked');

    await page.goto('/privacy');
    await expect(page.getByText('a separate key for your widgets')).toBeVisible();
  });

  test('switches games and opens the ones it cannot play', async () => {
    await signIn(context.request, unique('ada'));
    const ranked = await start('chess', { casual: false });
    await page.goto('/widget/_latest');
    const opens = widget().getByRole('link', { name: 'Open Chess' });
    await expect(opens).toBeVisible();
    await expect(status()).toContainText('Ranked game');

    const cards = await start('cribbage');
    await page.reload();
    await widget().getByRole('button', { name: 'Next game' }).click();
    await expect(widget().getByRole('link', { name: /^Open Cribbage/ })).toBeVisible();

    await widget().getByRole('link', { name: 'Choose a game' }).click();
    await expect(page.getByText('Your games')).toBeVisible();
    await expect(page.getByText('Against the computer')).toBeVisible();
    const row = page.locator(`a[href="/widget/pick/_table_${ranked.id}"]`);
    await expect(row).toContainText(`Chess with ${bo}`);
    await expect(row).toContainText('Ranked');
    // Opened directly, the page asks for the list early.
    await page.reload();
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/widget/_table_${ranked.id}$`));
    await expect(widget().getByRole('button', { name: 'Next game' })).toHaveCount(0);

    await page.goto(`/widget/_table_${cards.id}`);
    await widget()
      .getByRole('link', { name: /^Open Cribbage/ })
      .click();
    await expect(page).toHaveURL(new RegExp(`/table/${cards.id}`));

    await page.goto('/widget/_table_nothing');
    await expect(page.getByText('This game has ended')).toBeVisible();
    await page.goto('/widget/_nothing');
    await expect(page.getByText('No widget for this game')).toBeVisible();
  });
});
