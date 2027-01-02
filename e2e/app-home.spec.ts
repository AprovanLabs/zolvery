// The catalog at the root of a native app's tab of games (docs/app-contract.md).
import { expect, type Page, test } from '@playwright/test';
import { CALLS, nativeApp } from './native-app';
import { fits, idOf, signIn, unique } from './people';

const root = (page: Page, origin: string) =>
  nativeApp(page, origin, 'app', [...CALLS, 'refreshed'], true);
const field = (page: Page) => page.getByRole('searchbox', { name: 'Search games' });
const back = (page: Page) => page.getByRole('button', { name: 'Back', exact: true });
const hearts = (page: Page) => page.getByRole('button', { name: /^Favorite / });
const section = (page: Page, title: string) =>
  page.locator('main .section').filter({ has: page.locator('h2', { hasText: title }) });
const at = (page: Page) => {
  const u = new URL(page.url());
  return u.pathname + u.search;
};

/** Waits until the carousel has come to rest with card `i` first in view. */
async function rests(page: Page, i: number) {
  await expect(page.locator('.spot[data-current]').first()).toHaveAttribute(
    'href',
    (await page.locator('.spot').nth(i).getAttribute('href'))!,
  );
  await expect
    .poll(() =>
      page.locator('.spots').evaluate((row, i) => {
        const [one, two] = row.children as unknown as HTMLElement[];
        const end = row.scrollWidth - row.clientWidth;
        return Math.abs(row.scrollLeft - Math.min(end, i * (two.offsetLeft - one.offsetLeft)));
      }, i),
    )
    .toBeLessThan(2);
}

test('keeps the catalog and hands other pages to the app @phone', async ({ page, baseURL }) => {
  const app = await root(page, baseURL!);
  await page.goto('/');
  await app.find('route', (r) => r.path === '/' && r.canGoBack === false);
  await expect(page.locator('.topbar .brand')).toHaveText('Zolvery');
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  expect(await app.tell('back')).toBe(false);

  await page.locator('.featured').getByRole('link', { name: 'Play' }).click();
  await app.find('openApp', (a) => a.path.startsWith('/play/'));
  expect(at(page)).toBe('/');

  // Back returns to the same card and scroll position.
  await page.locator('.spots').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const across = await page.locator('.spot[data-current]').count();
  await page.getByRole('button', { name: 'Next featured' }).click();
  // A click on a moving card makes the test runner scroll the carousel itself.
  await rests(page, across);
  const card = page.locator('.spot').nth(across);
  const href = (await card.getAttribute('href'))!;
  const y = await page.evaluate(() => scrollY);
  expect(y).toBeGreaterThan(0);
  await card.click();
  await app.find('route', (r) => r.path === href && r.canGoBack === true);
  await page.getByRole('button', { name: 'Share' }).click();
  await app.find('share', (a) => a.url.endsWith(href));
  await back(page).click();
  await expect.poll(() => at(page)).toBe('/');
  await rests(page, across);
  await expect.poll(() => page.evaluate((was) => Math.abs(scrollY - was), y)).toBeLessThan(3);

  // A page opened from elsewhere sits one step above home.
  await page.getByRole('link', { name: 'All categories' }).click();
  expect(await app.tell('navigate', { path: href })).toBe(true);
  await expect.poll(() => at(page)).toBe(href);
  expect(await app.tell('back')).toBe(true);
  await expect.poll(() => at(page)).toBe('/');
  expect(await app.tell('navigate', { path: '/tables' })).toBe(false);

  await page.getByRole('link', { name: 'All categories' }).click();
  await page.locator('.group-head').first().click();
  await expect.poll(() => at(page)).toMatch(/^\/browse\//);
  expect(await app.tell('navigate', { path: '/' })).toBe(true);
  await expect.poll(() => at(page)).toBe('/');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);

  const links = await page
    .locator('a[href]')
    .evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
  expect(links.filter((l) => /^\/(make|maker|plans|pricing|pro)/.test(l))).toEqual([]);
  expect(app.all('unavailable')).toEqual([]);
  expect(app.all('close')).toEqual([]);
});

test('gives a page opened directly a way home', async ({ page, baseURL }) => {
  const app = await root(page, baseURL!);
  await page.goto('/browse/no-such-thing');
  await app.find('route', (r) => r.canGoBack === true);
  await page.getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('.featured')).toBeVisible();
  expect(at(page)).toBe('/');
});

test('searches from the field at the top @phone', async ({ page, baseURL }) => {
  const app = await root(page, baseURL!);
  await page.goto('/');
  await expect(field(page)).toHaveAttribute('placeholder', /^Search \d+ games$/);
  const name = await page.locator('.featured h3').innerText();
  await field(page).click();
  await expect.poll(() => at(page)).toBe('/?all=1');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type(name);
  await expect(page.locator('.rows a').first()).toContainText(name);

  await page.getByRole('button', { name: 'Filter' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Works offline')).toHaveCount(0);
  expect(await app.tell('back')).toBe(true);
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => at(page)).toBe('/');
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).not.toBeFocused();

  expect(await app.tell('search')).toBe(true);
  await expect(field(page)).toBeFocused();
  await expect.poll(() => at(page)).toBe('/?all=1');

  // Leaving any other way puts the keyboard away too.
  for (const leave of [() => app.tell('back'), () => app.tell('navigate', { path: '/' })]) {
    await field(page).click();
    await expect.poll(() => at(page)).toBe('/?all=1');
    await expect(field(page)).toBeFocused();
    await leave();
    await expect.poll(() => at(page)).toBe('/');
    await expect(field(page)).not.toBeFocused();
  }

  await app.tell('navigate', { path: '/browse' });
  await expect(page.locator('.group').first()).toBeVisible();
  expect(await app.tell('search')).toBe(true);
  await expect(field(page)).toBeFocused();
  await expect.poll(() => at(page)).toBe('/?all=1');
  expect(await fits(page)).toBe(true);
});

test('rereads favorites on coming back and on a pull', async ({ page, baseURL }) => {
  await signIn(page.request, unique('ada'));
  const account = await idOf(page.request);
  const app = await root(page, baseURL!);
  await page.goto('/');
  const rows = page.locator('.rows li');
  const slug = async (i: number) =>
    (await rows.nth(i).locator('a').getAttribute('href'))!.split('/')[2].split('?')[0];
  const [one, two] = [await slug(0), await slug(1)];
  const love = (s: string) =>
    page.request.post(`/api/favorites/${s}`, { data: { account, on: true } });

  await love(one);
  await app.tell('resume');
  await expect(section(page, 'Favorites').locator('li')).toHaveCount(1);

  await love(two);
  expect(await app.tell('refresh')).toBe(true);
  await app.find('refreshed');
  await expect(section(page, 'Favorites').locator('li')).toHaveCount(2);

  await hearts(page).last().click();
  await expect(hearts(page).last()).toHaveAttribute('aria-pressed', 'true');

  await page.route('**/api/games*', (r) => r.abort());
  expect(await app.tell('refresh')).toBe(true);
  await expect.poll(() => app.all('refreshed').length).toBe(2);
  await expect(page.getByRole('alert')).toContainText("Couldn't refresh");
  await expect(page.locator('.featured')).toBeVisible();
});

test('fills a tablet with columns', async ({ page, baseURL }) => {
  await root(page, baseURL!);
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto('/');
  const cards = page.locator('.spot[data-current]');
  await expect(cards).toHaveCount(2);
  const width = (await page.locator('main').boundingBox())!.width;
  expect(width).toBe(820);
  const popular = section(page, 'Popular').locator('li');
  expect((await popular.count()) % 2).toBe(0);
  const [a, b] = [await popular.nth(0).boundingBox(), await popular.nth(1).boundingBox()];
  expect(a!.y).toBe(b!.y);

  await page.getByRole('button', { name: 'Next featured' }).click();
  await rests(page, 2);
  await expect(cards.last()).toBeInViewport({ ratio: 0.95 });

  await page.setViewportSize({ width: 1366, height: 1024 });
  await expect(cards).toHaveCount(3);
  expect((await popular.count()) % 3).toBe(0);
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'All categories' }).click();
  await expect(page.locator('.group-list')).toBeVisible();
  await page.locator('.group-head').first().click();
  await expect(page.locator('.rows').first()).toHaveCSS('display', 'grid');
  expect(await fits(page)).toBe(true);

  await page.setViewportSize({ width: 700, height: 1000 });
  await expect(page.locator('main')).not.toHaveAttribute('data-columns');
});

test('leaves other web views and browsers as they were', async ({ page, baseURL, context }) => {
  const web = await context.newPage();
  await web.setViewportSize({ width: 1024, height: 1366 });
  await web.goto('/');
  await expect(web.locator('.spot[data-current]')).toHaveCount(1);
  expect((await web.locator('main').boundingBox())!.width).toBe(560);

  const app = await nativeApp(page, baseURL!, 'app');
  await page.setViewportSize({ width: 1024, height: 1366 });
  await page.goto('/');
  await expect(page.locator('.spot[data-current]')).toHaveCount(1);
  await expect(field(page)).toHaveCount(0);
  await expect(page.locator('.topbar .brand')).toHaveCount(0);
  expect((await page.locator('main').boundingBox())!.width).toBe(560);
  expect(await app.tell('refresh')).toBe(false);
  expect(await app.tell('search')).toBe(false);
  await page.locator('.featured').getByRole('link', { name: 'Play' }).click();
  await page.waitForURL(/\/play\//);
  expect(app.all('openApp')).toEqual([]);
});
