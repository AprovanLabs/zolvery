import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, type Page, test } from '@playwright/test';
import { choose, fits, maker, signIn, startGame, toSetup, unique } from './people';

const GAME = '/play/tic-tac-toe?mode=local';
const panel = (page: Page) => page.getByRole('button', { name: /^(Details|Scores)$/ });
const cell = (page: Page) =>
  page.frameLocator('iframe').getByRole('button', { name: /Row 1, column 1/ });

async function openPanel(page: Page) {
  if ((await panel(page).getAttribute('aria-expanded')) !== 'true') await panel(page).click();
}

test('searches the catalog @phone', async ({ page, request }) => {
  const real = await (await request.get('/api/games/tic-tac-toe')).json();
  const other = {
    ...real,
    slug: 'other',
    meta: undefined,
    manifest: { ...real.manifest, name: 'Moon Hop', daily: { attempts: 1, generated: true } },
  };
  await page.route('**/api/games', (r) => r.fulfill({ json: [real, other] }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Today/ })).toContainText('left');
  await expect(page.getByRole('heading', { name: 'Moon Hop' })).toBeVisible();

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByLabel('Search games').fill('tac');
  await expect(page.getByRole('heading', { name: '1 game' })).toBeVisible();
  await page.getByLabel('Search games').fill('zzz');
  await expect(page.getByText('No games found')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(page.getByRole('heading', { name: 'Moon Hop' })).toBeVisible();
});

test('filters a long catalog @phone', async ({ page, request }) => {
  const real = await (await request.get('/api/games/tic-tac-toe')).json();
  const list = Array.from({ length: 24 }, (_, i) => ({
    ...real,
    slug: `g${i}`,
    meta: undefined,
    manifest: {
      ...real.manifest,
      name: `Game number ${i}`,
      daily: null,
      seats: i < 6 ? { min: 1, max: 1 } : { min: 2, max: 2 },
    },
  }));
  await page.route('**/api/games', (r) => r.fulfill({ json: list.slice(0, 10) }));
  await page.goto('/');
  await expect(page.locator('.featured')).toBeVisible();
  const filter = page.getByRole('group', { name: 'Filter games' });
  await expect(filter).toHaveCount(0);

  await page.unroute('**/api/games');
  await page.route('**/api/games', (r) => r.fulfill({ json: list }));
  await page.reload();
  await expect(page.locator('.rows .row')).toHaveCount(11);
  await expect(page.locator('.rows img').last()).toHaveAttribute('loading', 'lazy');
  expect(await fits(page)).toBe(true);
  await page.getByRole('link', { name: 'See all: Popular' }).click();
  await expect(page.locator('.rows .row')).toHaveCount(24);
  await page.goBack();

  await filter.getByRole('button', { name: 'Solo' }).click();
  await expect(page.getByRole('heading', { name: '6 games' })).toBeVisible();
  await expect(page.locator('.rows .row')).toHaveCount(6);
  await filter.getByRole('button', { name: 'Multiplayer' }).click();
  await expect(page.locator('.rows .row')).toHaveCount(18);
  await filter.getByRole('button', { name: 'All' }).click();
  await expect(page.locator('.featured')).toBeVisible();
});

test("shows the player's status on the featured game", async ({ page, request }) => {
  const real = await (await request.get('/api/games/lettered')).json();
  await signIn(page.request, unique('lead'));
  await page.route('**/api/games', (r) => r.fulfill({ json: [real] }));
  await page.route('**/api/today', (r) =>
    r.fulfill({ json: { lettered: { status: 'finished', rank: 4 } } }),
  );
  await page.goto('/');
  await expect(page.locator('.featured')).toContainText('#4 today');
});

test('handles an empty or unreachable catalog', async ({ page }) => {
  await page.route('**/api/games', (r) => r.fulfill({ status: 503, json: { error: 'Busy now' } }));
  await page.goto('/');
  await expect(page.getByText('Busy now')).toBeVisible();
  await page.unroute('**/api/games');
  await page.route('**/api/games', (r) => r.fulfill({ json: [] }));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No games yet')).toBeVisible();
});

test('reads rules, shares, and remembers setup @phone', async ({ page, context, browserName }) => {
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/play/tic-tac-toe');
  await choose(page, 'Difficulty', 'hard');
  await startGame(page);
  await expect(cell(page)).toBeVisible();
  await page.getByRole('button', { name: 'Rules' }).click();
  await expect(page.locator('.prose strong').first()).toHaveText('The match ends');
  await expect(page.locator('.prose')).toContainText('Online matches count only at ranked tables.');
  await expect(page.locator('.prose li').last()).toHaveText(
    'Wins this week starts over each week and counts forfeits.',
  );
  await page.getByRole('button', { name: 'Done' }).click();
  await openPanel(page);

  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByText('Copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/play\/tic-tac-toe$/);
  await expect(dialog.getByRole('button', { name: 'Embed on a website' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.reload();
  await expect(cell(page)).toBeVisible();
  await toSetup(page);
  await expect(page.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('recovers when a game fails to download', async ({ page }) => {
  await page.route('**/rules.js', (r) => r.abort());
  await page.goto(GAME);
  await expect(page.getByText("couldn't be downloaded")).toBeVisible();
  await page.unroute('**/rules.js');
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(cell(page)).toBeVisible();
});

test('plays inside another site', async ({ page, baseURL }) => {
  const site = createServer((_, res) =>
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(`<iframe src="${baseURL}/embed/tic-tac-toe" width="600" height="640"></iframe>`),
  );
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  try {
    await page.goto(`http://localhost:${(site.address() as AddressInfo).port}/`);
    const embed = page.frameLocator('iframe');
    const first = embed.frameLocator('iframe').getByRole('button', { name: /Row 1, column 1/ });
    await first.click();
    await expect(first).toHaveAccessibleName(/X$/);
    await expect(embed.getByRole('link', { name: 'Open on Zolvery' })).toHaveAttribute(
      'target',
      '_blank',
    );
  } finally {
    site.closeAllConnections();
    site.close();
  }
});

test("links a game's maker to their profile", async ({ page, request }) => {
  const real = await (await request.get('/api/games/tic-tac-toe')).json();
  await page.route('**/api/games/tic-tac-toe', (r) =>
    r.fulfill({ json: { ...real, ownerId: 'maker-1', author: 'Ada' } }),
  );
  await page.goto(GAME);
  await openPanel(page);
  await page.getByRole('link', { name: 'Ada' }).click();
  await expect(page).toHaveURL('/players/maker-1');
});

test('offers makers embed code', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  await page.goto('/play/tic-tac-toe');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Embed on a website' }).click();
  await expect(dialog.getByLabel('Embed code')).toHaveValue(/\/embed\/tic-tac-toe/);
});
