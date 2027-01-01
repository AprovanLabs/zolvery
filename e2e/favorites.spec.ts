import { expect, type Page, test } from '@playwright/test';
import {
  cleanUp,
  fits,
  gameAction,
  idOf,
  list,
  maker,
  publish,
  release,
  signIn,
  signInOnPage,
  source,
  startGame,
  unique,
} from './people';

const shelf = (page: Page, name: string) =>
  page.locator('section.section', { has: page.getByRole('heading', { name, exact: true }) });
const row = (page: Page, slug: string) => page.locator(`.rows a[href="/play/${slug}"]`);
const heart = (page: Page, slug: string) =>
  page
    .locator('.rows li', { has: page.locator(`a[href="/play/${slug}"]`) })
    .getByRole('button', { name: /^Favorite / })
    .first();
const barHeart = (page: Page) =>
  page.locator('.topbar').getByRole('button', { name: 'Favorite', exact: true });
const tab = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Filter games' }).getByRole('button', { name, exact: true });
const stored = async (page: Page) =>
  (await (await page.request.get('/api/favorites')).json()).games as string[];
const onDevice = (page: Page) => page.evaluate(() => localStorage.getItem('zolvery.favorites'));

test('keeps favorites on the device and carries them into a new account @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/?favorites=1');
  await expect(page.getByText('No favorites yet')).toBeVisible();
  await page.getByRole('link', { name: 'Browse games' }).click();
  await expect(page.locator('.featured')).toBeVisible();
  await expect(tab(page, 'Favorites')).toHaveCount(0);

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await tab(page, 'Cards').click();
  await heart(page, 'hearts').click();
  await expect(heart(page, 'hearts')).toHaveAttribute('aria-pressed', 'true');
  await expect(tab(page, 'Favorites')).toBeVisible();

  await page.goto('/play/chess');
  await barHeart(page).click();
  await expect(barHeart(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await fits(page)).toBe(true);
  await page.reload();
  await expect(barHeart(page)).toHaveAttribute('aria-pressed', 'true');
  // It stays within reach during a match.
  await startGame(page);
  await expect(await gameAction(page, 'Favorite')).toHaveAttribute('aria-pressed', 'true');
  expect(await fits(page)).toBe(true);

  await page.goto('/');
  const mine = shelf(page, 'Favorites');
  await expect(mine.locator('a.row')).toHaveCount(2);
  await expect(mine.locator('a.row').first()).toHaveAttribute('href', '/play/chess');
  await expect(shelf(page, 'For you')).toContainText('Because you favorited');
  expect(await fits(page)).toBe(true);

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await tab(page, 'Favorites').click();
  await expect(page).toHaveURL(/favorites=1/);
  await page.getByLabel('Search games').fill('hearts');
  await expect(page.locator('.rows a.row')).toHaveCount(1);
  await page.getByLabel('Search games').fill('');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch', { name: 'Favorites only' })).toBeChecked();
  await dialog.getByRole('button', { name: 'A–Z' }).click();
  await dialog.getByRole('button', { name: 'Show 2 games' }).click();
  await page.getByRole('button', { name: 'Remove A–Z' }).click();

  // A row stays put after its heart is cleared, so the change can be undone.
  await heart(page, 'chess').click();
  await expect(heart(page, 'chess')).toHaveAttribute('aria-pressed', 'false');
  await heart(page, 'chess').click();
  await expect(heart(page, 'chess')).toHaveAttribute('aria-pressed', 'true');

  const code = unique('fav');
  await page.locator('main').getByRole('link', { name: 'Sign in' }).click();
  await signInOnPage(page, code);
  await expect(page).toHaveURL(/favorites=1/);
  await expect(page.locator('.rows a.row')).toHaveCount(2);
  expect(await stored(page)).toEqual(['chess', 'hearts']);
  expect(await onDevice(page)).toBeNull();

  const other = await browser.newContext({ baseURL });
  const there = await other.newPage();
  await signIn(there.request, code);
  await there.goto('/account');
  await there.getByRole('link', { name: 'Favorites' }).click();
  await heart(there, 'chess').click();
  await expect.poll(() => stored(there)).toEqual(['hearts']);
  await other.close();

  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(heart(page, 'chess')).toHaveAttribute('aria-pressed', 'false');

  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  await page.goto('/');
  await expect(page.locator('.featured')).toBeVisible();
  await expect(mine).toHaveCount(0);
});

test('carries over what a guest at a table favorited', async ({ page, browser, baseURL }) => {
  const host = await browser.newContext({ baseURL });
  await signIn(host.request, unique('ada'));
  const t = await (
    await host.request.post('/api/tables', { data: { game: 'tic-tac-toe' } })
  ).json();
  const name = unique('gus');
  await page.goto(`/table/${t.id}`);
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join table' }).click();
  await barHeart(page).click();
  await expect(barHeart(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await onDevice(page)).toBe('["tic-tac-toe"]');

  await page.getByRole('button', { name: `Guest menu: ${name}` }).click();
  await page.getByRole('link', { name: 'Create account' }).click();
  await page.getByLabel('Test account').fill(name);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(`/table/${t.id}`);
  await expect.poll(() => stored(page)).toEqual(['tic-tac-toe']);
  await expect(barHeart(page)).toHaveAttribute('aria-pressed', 'true');
  await host.close();
});

test('follows a maker game through a rename and lets go when it is deleted', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const studio = await browser.newContext({ baseURL });
  const by = await studio.newPage();
  await maker(by, baseURL!);
  const { id, slug } = await publish(by, { 'game.tsx': source(unique('Kept')) });
  const hidden = await release(by, { 'game.tsx': source(unique('Hush')) });
  await by.goto(`/play/${hidden.slug}`);
  await expect(by.locator('[data-details]')).toBeVisible();
  await expect(barHeart(by)).toHaveCount(0);

  await signIn(page.request, unique('fan'));
  await page.goto(`/play/${slug}`);
  await barHeart(page).click();
  await expect.poll(() => stored(page)).toEqual([slug]);

  const at = `/api/maker/games/${id}`;
  expect((await by.request.post(`${at}/unlist`, { data: {} })).ok()).toBe(true);
  await page.goto('/?favorites=1');
  await expect(page.getByText('No favorites yet')).toBeVisible();

  const renamed = unique('Anew');
  const { seq } = await (await by.request.get(at)).json();
  const saved = await (
    await by.request.post(at, { data: { seq, files: { 'game.tsx': source(renamed) } } })
  ).json();
  const out = await (await by.request.post(`${at}/publish`, { data: { seq: saved.seq } })).json();
  expect(out.slug).toBe(slug);
  await list(by.request, slug);
  await page.reload();
  await expect(row(page, slug)).toContainText(renamed);

  await cleanUp(by);
  await studio.close();
  expect(await stored(page)).toEqual([]);
  await page.reload();
  await expect(page.getByText('No favorites yet')).toBeVisible();
});

test('says when favorites fail to load or save @phone', async ({ page }) => {
  await signIn(page.request, unique('fav'));
  const account = await idOf(page.request);
  await page.request.post('/api/favorites/chess', { data: { account, on: true } });
  await page.route('**/api/favorites', (r) =>
    r.fulfill({ status: 500, json: { error: 'Broken' } }),
  );
  await page.goto('/?favorites=1');
  await expect(page.getByText("Your favorites didn't load")).toBeVisible();
  await page.unroute('**/api/favorites');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(row(page, 'chess')).toBeVisible();

  await page.route('**/api/favorites/chess', (r) =>
    r.fulfill({ status: 429, json: { error: 'Slow down' } }),
  );
  await heart(page, 'chess').click();
  await expect(page.getByRole('alert')).toContainText('Slow down');
  await expect(heart(page, 'chess')).toHaveAttribute('aria-pressed', 'true');
  expect(await fits(page)).toBe(true);
  await page.getByRole('button', { name: 'Dismiss' }).click();

  // During a match the problem shows even over the dialog that holds the heart.
  await page.goto('/play/chess?mode=local');
  await (await gameAction(page, 'Favorite')).click();
  await expect(page.getByRole('alert')).toContainText('Slow down');
  await page.getByRole('alert').getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
