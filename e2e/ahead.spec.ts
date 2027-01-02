import { expect, type Page, test } from '@playwright/test';
import { aheadOf, hearGreetings, reused, waiting } from './ahead';
import { nativeApp } from './native-app';
import { choose, fits, readRules, rulesOf, signIn, unique } from './people';
import { newcomers } from './returning';

const GAME = '/play/tic-tac-toe?mode=local';
const RULES = /\/g\/[^/]+\/rules\.js$/;
const FRAME = /\/f\/[0-9a-f]{32}/;
const board = (p: Page) => p.locator('.game-frame[data-ready]');
const cell = (p: Page) => p.frameLocator('iframe').getByRole('button', { name: /Row 1, column 1/ });

/** Every request the page made, as `METHOD /path?query`. */
function watch(page: Page) {
  const seen: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    seen.push(`${r.method()} ${u.pathname}${u.search}`);
  });
  return {
    seen,
    count: (what: RegExp) => seen.filter((s) => what.test(s)).length,
    posts: () => seen.filter((s) => s.startsWith('POST')),
  };
}

/** Holds back matching requests until the returned function is called. */
async function hold(page: Page, what: RegExp | string) {
  let free = () => {};
  const freed = new Promise<void>((r) => {
    free = r;
  });
  await page.route(what, async (route) => {
    await freed;
    await route.continue();
  });
  return free;
}

const kept = (p: Page) =>
  p.evaluate(() => [localStorage.getItem('zolvery.recent'), localStorage.getItem('zolvery.kept')]);

test.beforeEach(({ page }) => hearGreetings(page));

test('overlaps the downloads of a cold open @phone', async ({ page }) => {
  const asked = watch(page);
  const session = await hold(page, '**/api/session');
  const rules = await hold(page, RULES);
  const worker = page.waitForEvent('worker');
  await page.goto(GAME, { waitUntil: 'commit' });
  await expect.poll(() => asked.count(/\/api\/games\/tic-tac-toe$/)).toBe(1);
  session();
  await waiting(page);
  await worker;
  await expect(page.locator('.play-wait')).toBeVisible();
  expect(asked.count(/mixer-/)).toBe(0);
  rules();
  await expect(board(page)).toBeVisible();
  expect(await reused(page)).toBe(true);
  await expect.poll(() => asked.count(/mixer-/)).toBe(1);
  expect(asked.count(/\/api\/games\/tic-tac-toe$/)).toBe(1);
  expect(asked.count(/\/api\/session$/)).toBe(1);
  expect(asked.count(RULES)).toBe(1);
  expect(asked.count(FRAME)).toBe(1);
  expect(page.workers()).toHaveLength(1);
  await cell(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);
});

test('gives each later match a frame of its own and opens embeds', async ({ page }) => {
  await page.goto('/embed/tic-tac-toe');
  await expect(board(page)).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(1);
  await page.goto('/play/tic-tac-toe');
  await choose(page, 'Opponent', 'person');
  await page.getByRole('button', { name: 'Start game' }).click();
  await cell(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);
  await page.getByRole('button', { name: 'Restart' }).click();
  await expect(cell(page)).not.toHaveAccessibleName(/X$/);
  await expect(board(page)).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(1);
});

test.describe('newcomers', () => {
  test.beforeEach(({ context }) => newcomers(context));

  test('download the game while reading and start nothing @phone', async ({ page }) => {
    await signIn(page.request, unique('ada'));
    const asked = watch(page);
    const worker = page.waitForEvent('worker');
    await page.goto(GAME);
    await expect(rulesOf(page)).toBeVisible();
    await waiting(page);
    await worker;
    await expect.poll(() => asked.count(RULES)).toBe(1);
    await page.waitForTimeout(500);

    // No game code has run, nothing was recorded, and nothing else shows.
    await expect(page.frameLocator('iframe').locator('body')).toHaveText('', {
      useInnerText: true,
    });
    expect(asked.posts()).toEqual([]);
    expect(await kept(page)).toEqual([null, null]);
    expect(asked.count(/mixer-/)).toBe(0);
    await expect(page.locator('.play-wait')).toHaveCount(0);
    expect(await fits(page)).toBe(true);

    await readRules(page);
    expect(await reused(page)).toBe(true);
    expect(asked.count(RULES)).toBe(1);
    expect(asked.count(FRAME)).toBe(1);
    await expect(page.locator('iframe')).toBeFocused();
    await cell(page).click();
    await expect(cell(page)).toHaveAccessibleName(/X$/);
    await expect.poll(() => asked.count(/\/activity$/)).toBeGreaterThan(0);
  });

  test('may read longer than a frame is given to start', async ({ page }) => {
    await page.clock.install();
    await page.goto(GAME);
    await waiting(page);
    await page.clock.fastForward(90_000);
    await readRules(page);
    expect(await reused(page)).toBe(true);
    await cell(page).click();
    await expect(cell(page)).toHaveAccessibleName(/X$/);
  });

  test('see a failed download only once they start', async ({ page }) => {
    await page.route(RULES, (r) => r.abort());
    const failed = page.waitForEvent('requestfailed', (r) => RULES.test(r.url()));
    await page.goto(GAME);
    await failed;
    await expect(rulesOf(page)).toBeVisible();
    await expect(page.getByText('This game stopped')).toHaveCount(0);
    await page.unroute(RULES);
    await readRules(page);
  });

  test('start with a new frame when the early one failed', async ({ page }) => {
    await page.clock.install();
    await page.route(FRAME, (r) => r.abort());
    const failed = page.waitForEvent('requestfailed', (r) => FRAME.test(r.url()));
    await page.goto(GAME);
    await failed;
    await page.clock.fastForward(31 * 60_000);
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(rulesOf(page)).toBeVisible();
    await page.unroute(FRAME);
    await readRules(page);
  });

  test('leave no frame behind when they go back', async ({ page }) => {
    await page.goto('/play/tic-tac-toe');
    await page.getByRole('button', { name: 'Start game' }).click();
    await waiting(page);
    await page.goBack();
    await expect(page.locator('.entry')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
  });

  test('in the iOS app @phone', async ({ browser, page, baseURL }) => {
    const agent = await page.evaluate(() => navigator.userAgent);
    const context = await browser.newContext({
      baseURL,
      viewport: page.viewportSize(),
      userAgent: `${agent} ZolveryApp/2`,
    });
    await newcomers(context);
    const p = await context.newPage();
    await hearGreetings(p);
    const app = await nativeApp(p, baseURL!, 'app');
    const asked = watch(p);
    await p.goto(GAME);
    await expect(rulesOf(p)).toBeVisible();
    await waiting(p);
    expect(app.all('ready')).toEqual([]);
    expect(
      asked.seen.filter(
        (s) => s.includes('/api/games/tic-tac-toe?') || s.endsWith('/api/games/tic-tac-toe'),
      ),
    ).toEqual(['GET /api/games/tic-tac-toe?app=ios']);
    await readRules(p);
    expect(await reused(p)).toBe(true);
    await app.find('ready');
    await cell(p).click();
    await expect(cell(p)).toHaveAccessibleName(/X$/);
    await context.close();
  });

  test('in chat go straight to the board @phone', async ({ page, baseURL }) => {
    const app = await nativeApp(page, baseURL!, 'chat');
    await page.goto(GAME);
    await expect(board(page)).toBeVisible();
    await expect(rulesOf(page)).toHaveCount(0);
    await expect(aheadOf(page)).toHaveCount(0);
    await app.find('ready');
  });

  test('in the Android app @phone', async ({ page }) => {
    const asked = watch(page);
    await page.goto(`${GAME}&shell=android`);
    await expect(rulesOf(page)).toBeVisible();
    await waiting(page);
    expect(asked.count(/\/api\/games\/tic-tac-toe\?app=android$/)).toBe(1);
    expect(asked.count(/\/api\/games\/tic-tac-toe$/)).toBe(0);
    await readRules(page);
    expect(await reused(page)).toBe(true);
    await cell(page).click();
    await expect(cell(page)).toHaveAccessibleName(/X$/);
  });
});
