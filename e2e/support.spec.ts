import { expect, test } from '@playwright/test';
import { APP_LINKS, APP_PAGES, type AppCatalog, OPERATOR } from 'zolvery/platform';
import { fits, signIn, unique } from './people';

test('the support page shows the contact and leads to the game index @phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Support', exact: true }).click();
  await expect(page).toHaveURL('/support');
  await expect(page.getByRole('heading', { name: 'Help with Zolvery' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'privacy@example.test' })).toHaveAttribute(
    'href',
    'mailto:privacy@example.test',
  );
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'Game index' }).click();
  await expect(page).toHaveURL('/games');
  await expect(page.getByRole('heading', { name: 'All games' })).toBeVisible();
  await page.locator('.topbar a.back').click();
  await expect(page).toHaveURL('/support');

  await page.getByRole('link', { name: 'account deletion' }).click();
  await expect(page.getByRole('heading', { name: 'Delete your Zolvery account' })).toBeVisible();

  await signIn(page.request, unique('sp'));
  await page.goto('/account');
  await page.getByRole('link', { name: 'Support' }).click();
  await expect(page).toHaveURL('/support');
});

test('the support page points to GitHub when no contact is set', async ({ page }) => {
  await page.route('**/api/privacy', (r) => r.fulfill({ json: { contact: null } }));
  await page.goto('/support');
  await expect(page.getByRole('link', { name: 'GitHub' })).toBeVisible();
});

test('the game index links every game in the app @phone', async ({ page }) => {
  const { games } = (await (await page.request.get('/api/app/catalog')).json()) as AppCatalog;
  expect(games.length).toBeGreaterThan(0);
  await page.goto('/games');
  const links = page.locator('main a.row');
  await expect(links).toHaveCount(games.length);
  const hrefs = await links.evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
  expect(hrefs.sort()).toEqual(games.map((g) => g.path).sort());
  const claimed = (path: string) =>
    APP_LINKS.some((l) => (l.endsWith('*') ? path.startsWith(l.slice(0, -1)) : path === l));
  expect(hrefs.filter((h) => !claimed(h))).toEqual([]);
  expect(await fits(page)).toBe(true);

  const find = page.getByRole('searchbox', { name: 'Find a game' });
  await find.fill('zzzzqqqq');
  await expect(page.getByText('No games found')).toBeVisible();
  const [game] = games;
  await find.fill(game.name);
  await page.locator(`main a.row[href="${game.path}"]`).click();
  await expect(page).toHaveURL(new RegExp(`${game.path}(\\?|$)`));
});

test('the game index recovers from a failure and handles an empty catalog', async ({ page }) => {
  await page.route('**/api/app/catalog', (r) =>
    r.fulfill({ status: 503, json: { error: 'Busy now' } }),
  );
  await page.goto('/games');
  await expect(page.getByText('Busy now')).toBeVisible();
  await page.unroute('**/api/app/catalog');
  await page.route('**/api/app/catalog', async (r) => {
    const body = await (await r.fetch()).json();
    await r.fulfill({ json: { ...body, categories: [], games: [] } });
  });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No games yet')).toBeVisible();
});

test('terms and privacy name the operator and cover the app', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.locator('main')).toContainText(OPERATOR);
  await page.getByRole('link', { name: 'support page' }).click();
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  const text = page.locator('main');
  await expect(text).toContainText(`run by ${OPERATOR}`);
  await expect(text).toContainText('push token');
  await expect(text).toContainText('Apple Push Notification service');
  await expect(text.getByText(/Apple Push Notification service|Apple's push service/)).toHaveCount(
    1,
  );
});

test('pages the app opens name no other phone platform', async ({ page }) => {
  for (const path of [
    APP_PAGES.support,
    APP_PAGES.index,
    APP_PAGES.terms,
    APP_PAGES.privacy,
    APP_PAGES.account,
  ]) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('main .loading')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/Android|Google Play|Play Store/i);
  }
});
