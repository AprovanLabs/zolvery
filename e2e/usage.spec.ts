import { expect, type Page, test } from '@playwright/test';
import type { GameSummary } from 'zolvery/platform';
import {
  choose,
  cleanUp,
  fits,
  idOf,
  maker,
  moderator,
  openPanel,
  pick,
  publish,
  seatTwo,
  signIn,
  source,
  startGame,
  unique,
} from './people';

/** Plays a game of tic-tac-toe that the first player wins. */
async function moves(first: Page, second = first) {
  const cells = [
    [1, 1],
    [2, 1],
    [1, 2],
    [2, 2],
    [1, 3],
  ];
  for (const [i, [r, c]] of cells.entries())
    await (i % 2 ? second : first)
      .frameLocator('iframe')
      .getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) })
      .click();
}

test('asks for a rating once and lets the player change it @phone', async ({ page }) => {
  await signIn(page.request, unique('rate'));
  await page.goto('/play/tic-tac-toe');
  await choose(page, 'Opponent', 'person');
  await startGame(page);
  await moves(page);
  await expect(page.getByText('Player 1 won')).toBeVisible();
  const prompt = page.getByRole('region', { name: 'Rate this game' });
  await expect(prompt).toContainText('Did you enjoy Tic Tac Toe?');
  expect(await fits(page)).toBe(true);
  const height = () => page.locator('.rate').evaluate((e) => e.getBoundingClientRect().height);
  const before = await height();
  await prompt.getByRole('button', { name: 'Dislike' }).click();
  await expect(prompt).toContainText('What went wrong?');
  expect(await height()).toBe(before);
  await prompt.getByRole('button', { name: 'Too easy' }).click();
  await expect(prompt).toContainText('Thanks for rating');
  expect(await fits(page)).toBe(true);
  await prompt.getByRole('button', { name: 'Done rating' }).click();
  await expect(prompt).toHaveCount(0);
  expect(await height()).toBe(before);

  await openPanel(page);
  const panel = page.locator('.game-details');
  await expect(panel.getByRole('button', { name: 'Thumbs down' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await panel.getByRole('button', { name: 'Thumbs up' }).click();
  await expect
    .poll(
      async () => (await (await page.request.get('/api/games/tic-tac-toe/rating')).json()).rating,
    )
    .toEqual({ up: true });
});

test('asks both players at a table and respects a skip', async ({ page, browser, baseURL }) => {
  const { guest, close } = await seatTwo(page, browser, baseURL!, 'tic-tac-toe');
  await moves(page, guest);
  for (const p of [page, guest]) {
    const prompt = p.getByRole('region', { name: 'Rate this game' });
    await prompt.getByRole('button', { name: 'Skip rating' }).click();
    await expect(prompt).toHaveCount(0);
  }
  await openPanel(page);
  await expect(page.locator('.game-details').getByText('Your rating')).toBeVisible();
  await close();
});

test('shows makers rating totals', async ({ page, baseURL, browser }) => {
  await maker(page, baseURL!);
  const name = unique('Rated');
  const { slug } = await publish(page, { 'game.tsx': source(name) });
  const other = await (await browser.newContext({ baseURL })).newPage();
  await signIn(other.request, unique('fan'));
  await other.goto(`/play/${slug}`);
  const game = other.frameLocator('iframe');
  for (let i = 1; i <= 3; i++) {
    await game.getByRole('button', { name: 'Tap' }).click();
    if (i < 3) await expect(game.getByText(`Taps: ${i}`)).toBeVisible();
  }
  const prompt = other.getByRole('region', { name: 'Rate this game' });
  await prompt.getByRole('button', { name: 'Dislike' }).click();
  await prompt.getByRole('button', { name: 'Confusing' }).click();
  await expect(prompt).toContainText('Thanks for rating');
  const fan = await idOf(other.request);
  await other.context().close();

  await page.goto('/make');
  await page.getByRole('button', { name: `Stats for ${name}` }).click();
  await expect(page.getByRole('dialog')).toContainText('0% of 1 rating');
  await expect(page.getByRole('dialog')).toContainText('Confusing');
  await cleanUp(page);

  const mod = await moderator(baseURL!);
  await page.context().addCookies((await mod.storageState()).cookies);
  await mod.dispose();
  await page.goto(`/players/${fan}`);
  const toggle = page.getByRole('switch', { name: 'Count toward game ranking' });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.goto('/moderation/catalog');
  await page.getByRole('button', { name: 'Include' }).click();
  await expect(page.getByRole('button', { name: 'Include' })).toHaveCount(0);
});

async function finish(page: Page) {
  const known = page.waitForResponse((r) => r.url().endsWith('/rating'));
  await page.goto('/play/tic-tac-toe');
  await choose(page, 'Opponent', 'person');
  await startGame(page);
  await known;
  await moves(page);
  return page.getByRole('region', { name: 'Rate this game' });
}

test('offers to keep a liked game and shows moderators the rates @phone', async ({
  page,
  baseURL,
}) => {
  await signIn(page.request, unique('fan'));
  const prompt = await finish(page);
  await prompt.getByRole('button', { name: 'Like', exact: true }).click();
  await expect(prompt).toContainText('Thanks for rating');
  await prompt.getByRole('button', { name: 'Add to favorites' }).click();
  await expect(prompt.getByRole('button', { name: 'In your favorites' })).toBeVisible();
  await expect
    .poll(async () => (await (await page.request.get('/api/favorites')).json()).games)
    .toEqual(['tic-tac-toe']);

  await page.getByRole('button', { name: 'Play again' }).click();
  const again = page.waitForResponse((r) => r.url().endsWith('/rating/ask'));
  await moves(page);
  expect(await (await again).json()).toEqual({ ask: false });
  await expect(prompt).toHaveCount(0);

  const mod = await moderator(baseURL!);
  await page.context().clearCookies();
  await page.context().addCookies((await mod.storageState()).cookies);
  await mod.dispose();
  await page.goto('/moderation/catalog');
  const section = page.locator('section.section', { hasText: 'Popularity' });
  const fresh = page.waitForResponse(
    (r) => r.url().endsWith('/usage/popularity') && r.request().method() === 'POST',
  );
  await section.getByRole('button', { name: 'Refresh' }).click();
  await fresh;
  await section.getByRole('searchbox', { name: 'Find a game' }).fill('tic tac');
  const item = section.getByRole('listitem', { name: 'Tic Tac Toe' });
  await expect(item).toContainText('liked');
  await expect(item).toContainText('favorited');
  expect(await fits(page)).toBe(true);
  await item.getByRole('button', { name: 'Details for Tic Tac Toe' }).click();
  await expect(page.getByRole('dialog')).toContainText('Answered when asked');
  expect(await fits(page)).toBe(true);
});

test('keeps the question in place when a rating fails', async ({ page }) => {
  await signIn(page.request, unique('oops'));
  const prompt = await finish(page);
  await page.route('**/rating', (r) =>
    r.request().method() === 'POST'
      ? r.fulfill({ status: 500, json: { error: 'Try later' } })
      : r.continue(),
  );
  await prompt.getByRole('button', { name: 'Like', exact: true }).click();
  await expect(prompt).toContainText('Try later');
  await expect(prompt.getByRole('button', { name: 'Like', exact: true })).toBeVisible();
});

test('browses trending and top rated games @phone', async ({ page }) => {
  await page.goto('/?all=1');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Top rated only')).toHaveCount(0);

  const all: GameSummary[] = await (await page.request.get('/api/games')).json();
  const dice = all.filter((g) => g.meta?.category === 'dice' && !g.manifest.daily).slice(-4);
  const cards = all.filter((g) => g.meta?.category === 'cards' && !g.manifest.daily).slice(-4);
  const list = all.map((g) => {
    const t = dice.indexOf(g);
    const r = cards.indexOf(g);
    return {
      ...g,
      ...(t >= 0 ? { trending: t + 1 } : {}),
      ...(r >= 0 ? { topRated: r + 1, liked: 95 } : {}),
    };
  });
  await page.route('**/api/games', (r) => r.fulfill({ json: list }));
  await page.goto('/');
  const shelf = (title: string) =>
    page.locator('section.section', { has: page.getByRole('heading', { name: title }) });
  await expect(shelf('Trending').locator('a.row').first()).toHaveAttribute(
    'href',
    `/play/${dice[0].slug}`,
  );
  await expect(shelf('Top rated').locator('a.row').first()).toContainText('95% liked it');
  const first = page.getByRole('navigation', { name: 'Categories' }).getByRole('link').first();
  await expect(first).toContainText('Dice');
  await expect(first).toContainText('Trending');
  expect(await fits(page)).toBe(true);

  await page.goto('/?q=trending');
  await expect(page.locator('.rows a.row').first()).toHaveAttribute(
    'href',
    `/play/${dice[0].slug}`,
  );
  await page.goto('/?all=1');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await pick(dialog.getByRole('combobox', { name: 'Sort by' }), 'trending');
  await expect(page).toHaveURL(/sort=trending/);
  await dialog.getByRole('switch', { name: 'Top rated only' }).click();
  await dialog.getByRole('button', { name: 'Show 4 games' }).click();
  await expect(page.locator('.rows a.row')).toHaveCount(4);
  expect(await fits(page)).toBe(true);
});
