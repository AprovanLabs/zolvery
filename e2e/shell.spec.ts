import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, type Page, test } from '@playwright/test';
import {
  choose,
  closePanel,
  fits,
  gameAction,
  maker,
  openMore,
  openPanel,
  signIn,
  startGame,
  toSetup,
  unique,
} from './people';

const GAME = '/play/tic-tac-toe?mode=local';
const cell = (page: Page) =>
  page.frameLocator('iframe').getByRole('button', { name: /Row 1, column 1/ });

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

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await filter.getByRole('button', { name: 'Solo' }).click();
  await expect(page.getByRole('heading', { name: '6 games' })).toBeVisible();
  await expect(page.locator('.rows .row')).toHaveCount(6);
  await filter.getByRole('button', { name: 'Multiplayer' }).click();
  await expect(page.locator('.rows .row')).toHaveCount(18);
  await filter.getByRole('button', { name: 'All' }).click();
  await expect(page.locator('.rows .row')).toHaveCount(24);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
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
  await (await gameAction(page, 'Share')).click();
  const dialog = page.getByRole('dialog', { name: 'Share', exact: true });
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByText('Copied')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/play\/tic-tac-toe$/);
  await expect(dialog.getByRole('button', { name: 'Embed on a website' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.reload();
  await expect(cell(page)).toBeVisible();
  await toSetup(page);
  await expect(page.getByLabel('Difficulty', { exact: true })).toHaveAttribute(
    'data-value',
    'hard',
  );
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

test('opens everything in the top bar in the same dialog @phone', async ({ page, isMobile }) => {
  await signIn(page.request, unique('bar'));
  await page.goto(GAME);
  await expect(cell(page)).toBeVisible();
  const entries = page.locator('.topbar [aria-haspopup="dialog"]');
  const names = await entries.evaluateAll((all) => all.map((e) => e.getAttribute('data-tip')!));
  expect(names).toEqual(
    expect.arrayContaining(isMobile ? ['Rules', 'More'] : ['Rules', 'Share', 'Scores']),
  );

  const looks = new Set<string>();
  for (const name of [...names, ...(isMobile ? ['Share'] : []), 'Feedback']) {
    if (names.includes(name))
      await page.locator('.topbar').getByRole('button', { name, exact: true }).click();
    else await (await gameAction(page, name)).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).not.toHaveAccessibleName(/Tic Tac Toe/);
    const box = (await dialog.boundingBox())!;
    const view = page.viewportSize()!;
    if (isMobile) {
      expect(box.width).toBe(view.width);
      // The sheet settles on the bottom edge.
      await expect
        .poll(async () => {
          const b = (await dialog.boundingBox())!;
          return Math.round(b.y + b.height);
        })
        .toBe(view.height);
    }
    looks.add(
      await dialog.evaluate((d) => {
        const s = getComputedStyle(d);
        const head = getComputedStyle(d.querySelector('.dialog-head')!);
        return [s.width, s.borderRadius, s.backgroundColor, head.padding, head.borderBottom].join();
      }),
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
  expect(looks.size).toBe(1);

  const scores = await openPanel(page);
  await expect(scores).toHaveAccessibleName(isMobile ? 'More' : 'Scores');
  await closePanel(page);
  await openPanel(page);
  await scores.getByRole('link', { name: 'Full leaderboard' }).click();
  await expect(page).toHaveURL(/\/boards\/tic-tac-toe/);
  await page.goBack();
  await expect(cell(page)).toBeVisible();
  await expect(scores).toHaveCount(0);

  // Keys scroll long content, and a tablet's bar still fits.
  await page.setViewportSize({ width: 700, height: 320 });
  expect(await fits(page)).toBe(true);
  expect((await page.locator('.topbar-title').boundingBox())!.width).toBeGreaterThan(70);
  await expect(page.locator('.topbar').getByRole('button', { name: 'Share' })).toBeVisible();
  const body = (await openPanel(page)).locator('.dialog-body');
  await expect(scores.getByRole('link', { name: 'Full leaderboard' })).toBeVisible();
  await page.keyboard.press('PageDown');
  await expect.poll(() => body.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
});

test('shows icons in the top bar and labels the rest under More @phone', async ({
  page,
  isMobile,
}) => {
  await signIn(page.request, 'e2e-mod');
  await page.goto(GAME);
  await expect(cell(page)).toBeVisible();
  const bar = page.locator('.topbar .bar-icons');
  const named = (name: string) => bar.getByRole('button', { name, exact: true });
  await expect(named('Restart')).toBeVisible();
  const icons = await bar.locator('.bar-btn').allTextContents();
  expect(icons).toEqual(
    isMobile
      ? ['Rules', 'Mute sound', 'Restart', 'More']
      : ['Rules', 'Mute sound', 'Restart', 'Favorite', 'Share', 'Scores', 'More'],
  );
  for (const label of await bar.locator('.bar-label').all())
    expect((await label.boundingBox())!.width).toBeLessThanOrEqual(1);

  const tip = page.locator('.tip');
  const menu = await openMore(page);
  await expect(menu.locator('.bar-btn')).toHaveText(
    isMobile ? ['Favorite', 'Share', 'Unlist', 'Feedback'] : ['Unlist', 'Feedback'],
  );
  await expect(menu.getByText('Feedback')).toBeInViewport({ ratio: 1 });
  if (isMobile) {
    await closePanel(page);
    // The setup screen has room for the icons, and lists the rest in a sheet.
    await page.goto('/play/tic-tac-toe');
    await expect(named('Scores')).toBeVisible();
    await named('More').click();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await sheet.getByRole('button', { name: 'Feedback' }).click();
    await expect(page.getByRole('dialog', { name: 'Feedback' })).toBeVisible();
    await expect(sheet).toHaveCount(0);
    return;
  }

  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-list')).toHaveCount(0);
  await expect(named('More')).toBeFocused();

  await named('Share').hover();
  await expect(tip).toHaveText('Share');
  await named('Favorite').hover();
  await expect(tip).toHaveText('Add to favorites');
  await page.mouse.move(400, 400);
  await expect(tip).toHaveCount(0);

  // The keyboard reaches the same names and actions.
  await named('Scores').focus();
  await page.keyboard.press('Tab');
  await expect(tip).toHaveText('More');
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('button', { name: 'Unlist' })).toBeFocused();
  await expect(tip).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('button', { name: 'Feedback' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Feedback' })).toBeVisible();
  await expect(page.locator('.menu-list')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // A tablet keeps the same bar, and a press outside closes the menu.
  await page.setViewportSize({ width: 768, height: 1024 });
  expect(await bar.locator('.bar-btn').allTextContents()).toEqual(icons);
  expect(await fits(page)).toBe(true);
  await openMore(page);
  await expect(menu.getByText('Feedback')).toBeInViewport({ ratio: 1 });
  await page.mouse.click(100, 600);
  await expect(page.locator('.menu-list')).toHaveCount(0);
});

test('offers makers embed code', async ({ page, baseURL }) => {
  await maker(page, baseURL!);
  await page.goto('/play/tic-tac-toe');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Embed on a website' }).click();
  await expect(dialog.getByLabel('Embed code')).toHaveValue(/\/embed\/tic-tac-toe/);
});
