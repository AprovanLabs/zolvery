import { expect, type Page, test } from '@playwright/test';
import { ALERT_SHELL, ANDROID_PACKAGE, APP_PAGES, IOS_AGENT } from 'zolvery/platform';
import { TIP_URL } from '../apps/web/src/tips/link';
import { CALLS, nativeApp } from './native-app';
import { fits } from './people';

const { host, origin } = new URL(TIP_URL);
const tips = (page: Page) => page.locator(`a[href*="${host}"], img[src*="coffee"]`);
const footer = (page: Page) => page.locator('footer.foot');

/** Waits for the home page's footer, then checks that it asks for no tip. */
async function none(page: Page) {
  await expect(footer(page).getByRole('link', { name: 'Terms' })).toBeVisible();
  await expect(tips(page)).toHaveCount(0);
  await expect(footer(page)).not.toContainText(/coffee/i);
}

test('the footer links to the tip page @phone', async ({ page, context }) => {
  const asked: string[] = [];
  await context.route(`${origin}/**`, (r) => {
    asked.push(r.request().url());
    return r.fulfill({ contentType: 'text/html', body: '<h1>Tips</h1>' });
  });
  await page.goto('/');
  const link = footer(page).getByRole('link', { name: 'Buy me a coffee', exact: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', TIP_URL);
  await expect(tips(page)).toHaveCount(2);
  const logo = link.locator('img');
  await expect(logo).toBeVisible();
  await expect
    .poll(() => logo.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  expect(await fits(page)).toBe(true);
  expect(asked).toEqual([]);

  const opened = context.waitForEvent('page');
  await link.click();
  await expect((await opened).getByRole('heading', { name: 'Tips' })).toBeVisible();
  expect(asked).toEqual([TIP_URL]);
});

test('pages that store listings name have no tip link', async ({ page }) => {
  for (const path of [APP_PAGES.support, APP_PAGES.index, APP_PAGES.terms, APP_PAGES.privacy]) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    await expect(page.locator('main .loading')).toHaveCount(0);
    await expect(tips(page)).toHaveCount(0);
  }
});

test('prerendered HTML has no tip link', async ({ request }) => {
  const home = await (await request.get('/')).text();
  expect(home).toContain('href="/privacy"');
  expect(home).not.toContain(host);
  expect(home).not.toContain('Buy me a coffee');
});

test('the Android app asks for no tip @phone', async ({ page, context }) => {
  await page.goto('/play/chess?shell=android');
  await expect(page.locator('.topbar')).toBeVisible();
  await page.goto('/');
  await none(page);

  // A notification opens a new window of the app.
  const opened = await context.newPage();
  await opened.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => real(q === '(display-mode: standalone)' ? 'all' : q);
  });
  await opened.goto(`/?shell=${ALERT_SHELL}`);
  await none(opened);
});

test('a window the Android app opened asks for no tip', async ({ page }) => {
  await page.addInitScript((id) => {
    Object.defineProperty(document, 'referrer', { get: () => `android-app://${id}/` });
  }, ANDROID_PACKAGE);
  await page.goto('/');
  await none(page);
});

for (const surface of ['app', 'chat'] as const)
  test(`the iOS ${surface} surface asks for no tip @phone`, async ({ page, baseURL }) => {
    const app = await nativeApp(page, baseURL!, surface);
    await page.goto('/');
    await app.find('route');
    await none(page);
  });

test('the home at the root of an iOS tab asks for no tip @phone', async ({ page, baseURL }) => {
  const app = await nativeApp(page, baseURL!, 'app', [...CALLS, 'refreshed'], true);
  await page.goto('/');
  await app.find('route', (r) => r.path === '/' && r.canGoBack === false);
  await none(page);
  await app.tell('resume');
  expect(await app.tell('refresh')).toBe(true);
  await app.find('refreshed');
  await none(page);
  await page.goto('/?all=1');
  await expect(page.locator('main a').first()).toBeVisible();
  await expect(tips(page)).toHaveCount(0);
  expect(await app.tell('navigate', { path: '/' })).toBe(true);
  await expect(page).toHaveURL('/');
  await none(page);
  expect(app.all('openOutside')).toEqual([]);
});

test('an iOS web view without the bridge asks for no tip', async ({ page }) => {
  await page.addInitScript((mark) => {
    const agent = `${navigator.userAgent} ${mark}1`;
    Object.defineProperty(navigator, 'userAgent', { get: () => agent });
  }, IOS_AGENT);
  await page.goto('/');
  await none(page);
});

test('a chat host without the bridge asks for no tip', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__zolveryHost = { origin: location.origin, chat: true };
  });
  await page.goto('/');
  await none(page);
});
