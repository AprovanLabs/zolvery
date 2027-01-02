import { type Browser, expect, type Page, test } from '@playwright/test';
import { TERMS_VERSION } from 'zolvery/platform';
import { nativeApp } from './native-app';
import {
  cleanUp,
  closePanel,
  fits,
  gameAction,
  maker,
  openPanel,
  publish,
  signIn,
  source,
  unique,
} from './people';

test.afterEach(({ page }) => cleanUp(page));

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const nav = (p: Page) => p.getByRole('navigation', { name: 'Main' });
const areas = (p: Page) => p.getByRole('navigation', { name: 'Moderation areas' });
const outside = (p: Page) => p.getByText("This page isn't available in the app.");
const ANDROID = '/?shell=android';

async function open(browser: Browser, like: Page, baseURL: string, code?: string) {
  const context = await browser.newContext({ baseURL, viewport: like.viewportSize() });
  const p = await context.newPage();
  if (code) await signIn(p.request, code);
  return p;
}

/** Goes from the home page to the catalog in moderation, then unlists `slug` from its page. */
async function moderate(mod: Page, slug: string, name: string) {
  await nav(mod).getByRole('link', { name: 'Moderation' }).click();
  await expect(mod).toHaveURL('/moderation');
  await areas(mod).getByRole('link', { name: 'Catalog' }).click();
  await mod.getByLabel('Find a game to unlist').fill(name);
  await button(mod, `Unlist ${name}`).waitFor();
  await mod.locator(`a[href="/play/${slug}"]`).click();

  await (await gameAction(mod, 'Unlist')).click();
  await expect(mod.getByRole('dialog', { name: 'Unlist this game?' })).toBeVisible();
  expect(await fits(mod)).toBe(true);
  await button(mod, 'Unlist game').click();
  const notice = mod.locator('.play-notice');
  await expect(notice).toContainText('Unlisted');
  await notice.getByRole('button', { name: 'Relist' }).click();
  await button(mod, 'Relist game').click();
  await expect(await gameAction(mod, 'Unlist')).toBeVisible();
  await expect(notice).not.toContainText('Unlisted');
}

/** The home page and a game's page offer nothing for moderators. */
async function noTools(p: Page) {
  await expect(p.locator('a[href^="/play/"]').first()).toBeVisible();
  await expect(p.locator('a[href^="/moderation"]')).toHaveCount(0);
  await p.goto('/play/chess');
  await expect(p.locator('.entry')).toBeVisible();
  await expect(button(p, 'Unlist')).toHaveCount(0);
  await openPanel(p);
  await expect(button(p, 'Unlist')).toHaveCount(0);
  await expect(button(p, 'Catalog listing')).toHaveCount(0);
  await closePanel(p);
}

test('a moderator reaches moderation and unlists a game @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000);
  await maker(page, baseURL!);
  const name = unique('Reachable');
  const { slug } = await publish(page, { 'game.tsx': source(name) });

  const mod = await open(browser, page, baseURL!, 'e2e-mod');
  await mod.goto('/play/chess');
  await expect(mod.locator('.entry').getByRole('button', { name: 'Unlist' })).toBeVisible();
  expect(await fits(mod)).toBe(true);
  await mod.goto('/');
  await moderate(mod, slug, name);

  await page.goto('/');
  await noTools(page);
  await page.goto('/moderation');
  await expect(page.getByRole('heading', { name: 'Moderators only' })).toBeVisible();
  await mod.context().close();
});

test('the Android app gives moderators their tools and no editor @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(60_000);
  await maker(page, baseURL!);
  const name = unique('Handheld');
  const { slug } = await publish(page, { 'game.tsx': source(name) });

  const mod = await open(browser, page, baseURL!, 'e2e-mod');
  const narrowed = mod.waitForRequest('**/api/games?app=android');
  await mod.goto(ANDROID);
  await narrowed;
  await expect(nav(mod).getByRole('link')).toHaveCount(2);
  await expect(mod.locator('a[href^="/make"]')).toHaveCount(0);
  expect(await fits(mod)).toBe(true);
  await moderate(mod, slug, name);

  await mod.goto('/play/chess');
  await expect(mod.locator('.entry').getByRole('button', { name: 'Unlist' })).toBeVisible();
  const panel = await openPanel(mod);
  await expect(panel.getByRole('button', { name: 'Catalog listing' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Remix' })).toHaveCount(0);
  await closePanel(mod);
  await mod.goto('/account');
  await mod.getByRole('link', { name: 'Makers and invites' }).click();
  await expect(mod).toHaveURL('/account/makers');
  await expect(mod.locator('main')).toBeVisible();
  await expect(outside(mod)).toHaveCount(0);
  for (const path of ['/make', '/review/submit/x']) {
    await mod.goto(path);
    await expect(outside(mod)).toBeVisible();
  }

  // The installed web app in the same browser keeps the whole site.
  const web = await mod.context().newPage();
  await web.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => real(q === '(display-mode: standalone)' ? 'all' : q);
  });
  await web.goto('/');
  await expect(nav(web).getByRole('link', { name: 'My games' })).toBeVisible();
  await expect(nav(web).getByRole('link', { name: 'Moderation' })).toBeVisible();
  await mod.context().close();
});

test('players and guests in the Android app see no moderation', async ({
  page,
  browser,
  baseURL,
}) => {
  await maker(page, baseURL!);
  const { slug } = await publish(page, { 'game.tsx': source(unique('Elsewhere')) });
  const player = await open(browser, page, baseURL!, unique('pl'));
  const visitor = await open(browser, page, baseURL!);
  const guest = await open(browser, page, baseURL!);
  const joined = await guest.request.post('/api/tables/guest', {
    data: { name: unique('gus'), terms: TERMS_VERSION, game: 'chess' },
  });
  expect(joined.ok(), await joined.text()).toBe(true);

  for (const p of [page, player, visitor, guest]) {
    await p.goto(ANDROID);
    await expect(p.locator('a[href^="/play/"]').first()).toBeVisible();
    await expect(nav(p)).toHaveCount(0);
    await noTools(p);
    for (const path of ['/moderation', '/moderation/catalog', '/account/makers', '/review/x']) {
      await p.goto(path);
      await expect(outside(p)).toBeVisible();
    }
    await p.goto(`/play/${slug}`);
    await expect(p.getByText("This game isn't available in the app.")).toBeVisible();
  }
  for (const p of [player, visitor, guest]) await p.context().close();
});

test('the iOS app leaves moderation out for moderators too', async ({ page, baseURL }) => {
  await signIn(page.request, 'e2e-mod');
  await nativeApp(page, baseURL!, 'app');
  await page.goto('/');
  await noTools(page);
  for (const path of ['/moderation', '/moderation/catalog', '/account/makers']) {
    await page.goto(path);
    await expect(outside(page)).toBeVisible();
  }
});
