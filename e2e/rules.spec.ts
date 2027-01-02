import { expect, type Page, request, test } from '@playwright/test';
import {
  choose,
  cleanUp,
  draft,
  fits,
  listable,
  maker,
  publish,
  readRules,
  release,
  rulesOf,
  signIn,
  source,
  startGame,
  toSetup,
  unique,
} from './people';
import { newcomers } from './returning';

test.beforeEach(({ context }) => newcomers(context));

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const bar = (p: Page) => p.locator('.topbar').getByRole('button', { name: 'Rules' });
const frame = (p: Page) => p.locator('.game-frame[data-ready]');
const cell = (p: Page) => p.frameLocator('iframe').getByRole('button', { name: /Row 1, column 1/ });
const forget = (p: Page) => p.evaluate(() => localStorage.setItem('zolvery.known', '[]'));

test('shows the rules before the first match of each game @phone', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  await expect(page.locator('.entry')).toBeVisible();
  await expect(rulesOf(page)).toHaveCount(0);
  await choose(page, 'Opponent', 'person');
  await button(page, 'Start game').click();

  await expect(rulesOf(page)).toHaveAccessibleName('How to play');
  await expect(rulesOf(page)).toContainText('Find these again with the book icon');
  await expect(rulesOf(page).locator('.prose strong').first()).toHaveText('The match ends');
  await expect(page.locator('iframe:visible')).toHaveCount(0);
  await expect(button(page, 'Start playing')).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);

  // Leaving without closing them shows them again.
  await page.reload();
  await readRules(page);
  await expect(rulesOf(page)).toHaveCount(0);
  await cell(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);

  await page.reload();
  await expect(frame(page)).toBeVisible();
  await toSetup(page);
  await startGame(page);

  // Signing in on the same device keeps what was learned.
  await signIn(page.request, unique('ada'));
  await page.goto('/play/tic-tac-toe?mode=local');
  await expect(frame(page)).toBeVisible();

  await page.goto('/play/four-in-a-row?mode=local');
  await expect(rulesOf(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(frame(page)).toBeVisible();
  await page.reload();
  await expect(frame(page)).toBeVisible();
});

test('opens the rules in one tap from the top bar @phone', async ({ page, isMobile }) => {
  await page.goto('/play/tic-tac-toe');
  await expect(bar(page)).toHaveAttribute('data-tip', 'Rules');
  expect((await bar(page).boundingBox())!.width).toBeLessThanOrEqual(40);
  await bar(page).click();
  await button(page, 'Done').click();
  await expect(rulesOf(page)).toHaveCount(0);
  // Having read them already, the player goes straight in.
  await startGame(page);

  if (isMobile) await page.setViewportSize({ width: 360, height: 720 });
  await expect(bar(page)).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);
  const title = await page.locator('.topbar-title').boundingBox();
  expect(title!.width).toBeGreaterThan(70);
  if (isMobile) {
    const name = page.locator('.topbar-title > span:last-child');
    expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect(title!.width).toBeGreaterThanOrEqual(130);
  }

  await bar(page).click();
  await expect(rulesOf(page)).toBeVisible();
  await rulesOf(page).getByRole('button', { name: 'Close' }).click();
  await expect(rulesOf(page)).toHaveCount(0);
  await expect(page.locator('iframe')).toBeFocused();
});

test('resumes a match without the rules', async ({ page }) => {
  await page.goto('/play/tic-tac-toe');
  await choose(page, 'Opponent', 'person');
  await button(page, 'Start game').click();
  await readRules(page);
  await cell(page).click();
  await expect(cell(page)).toHaveAccessibleName(/X$/);
  await forget(page);
  await page.reload();
  await expect(cell(page)).toHaveAccessibleName(/X$/);
  await expect(rulesOf(page)).toHaveCount(0);
  await toSetup(page);
  await startGame(page);
});

test('starts no daily or timed match while the rules are open @phone', async ({ page }) => {
  await signIn(page.request, unique('ada'));
  for (const slug of ['lettered', 'sudoku']) {
    const started: string[] = [];
    const watch = (r: { method(): string; url(): string }) => {
      if (r.method() === 'POST' && r.url().includes('/api/matches')) started.push(r.url());
    };
    page.on('request', watch);
    await page.goto(`/play/${slug}?mode=daily`);
    await expect(rulesOf(page)).toBeVisible();
    await expect(page.locator('iframe:visible')).toHaveCount(0);
    const today = await (await page.request.get(`/api/games/${slug}/today`)).json();
    expect(today.match).toBeNull();
    expect(started).toEqual([]);
    await readRules(page);
    page.off('request', watch);
    expect(started.length).toBeGreaterThan(0);
  }

  // A match begun on another device resumes at once.
  await forget(page);
  await page.goto('/play/lettered?mode=daily');
  await expect(frame(page)).toBeVisible();
  await expect(rulesOf(page)).toHaveCount(0);
});

test('shows the rules at a table before play begins @phone', async ({ page, browser, baseURL }) => {
  await signIn(page.request, unique('ada'));
  const open = async () =>
    (await (await page.request.post('/api/tables', { data: { game: 'tic-tac-toe' } })).json())
      .id as string;
  const id = await open();
  await page.goto(`/table/${id}`);
  await button(page, 'Got it').click();
  await expect(page.getByLabel('Invite link')).toBeVisible();

  const other = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  await newcomers(other);
  const guest = await other.newPage();
  await guest.goto(`/table/${id}`);
  await button(guest, 'Got it').click();
  await guest.getByLabel('Your name').fill(unique('gus'));
  await button(guest, 'Join table').click();
  for (const p of [page, guest]) {
    await expect(frame(p)).toBeVisible();
    await expect(rulesOf(p)).toHaveCount(0);
  }
  await bar(guest).click();
  await expect(rulesOf(guest)).toBeVisible();
  await other.close();

  // The rules give way when the match starts.
  const next = await open();
  await forget(page);
  await page.goto(`/table/${next}`);
  await expect(rulesOf(page)).toBeVisible();
  const bo = await request.newContext({ baseURL });
  await signIn(bo, unique('bo'));
  expect((await bo.post(`/api/tables/${next}/join`, { data: {} })).ok()).toBe(true);
  await expect(frame(page)).toBeVisible();
  await expect(rulesOf(page)).toHaveCount(0);
  await bo.dispose();
});

test('leaves embedded games to the reader', async ({ page }) => {
  await page.goto('/embed/tic-tac-toe');
  await expect(frame(page)).toBeVisible();
  await expect(rulesOf(page)).toHaveCount(0);
  await button(page, 'Rules').click();
  await expect(rulesOf(page)).toBeVisible();
  await button(page, 'Done').click();
  await expect(rulesOf(page)).toHaveCount(0);
});

test.describe('maker games', () => {
  test.afterEach(({ page }) => cleanUp(page));

  test('follow the same path, except in the editor or without rules', async ({ page, baseURL }) => {
    await maker(page, baseURL!);
    const d = await draft(page, listable(source(unique('d'))));
    await page.goto(`/make/${d.id}`);
    await expect(page.frameLocator('iframe').getByText('Taps: 0')).toBeVisible();
    await expect(rulesOf(page)).toHaveCount(0);

    const bare = await release(page, { 'game.tsx': source(unique('b')) });
    await page.goto(`/play/${bare.slug}?mode=local`);
    await expect(frame(page)).toBeVisible();
    await expect(rulesOf(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);

    const g = await publish(page, listable(source(unique('g'))));
    await page.goto(`/play/${g.slug}`);
    await expect(rulesOf(page)).toContainText('Tap three times.');
    await readRules(page);
  });
});
