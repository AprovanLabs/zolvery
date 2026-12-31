import { expect, type Page, test } from '@playwright/test';
import {
  choose,
  cleanUp,
  fits,
  idOf,
  maker,
  moderator,
  openPanel,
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
  await prompt.getByRole('button', { name: 'Thumbs down' }).click();
  await prompt.getByRole('button', { name: 'Too easy' }).click();
  await expect(prompt).toContainText('Thanks for rating');
  expect(await fits(page)).toBe(true);
  await prompt.getByRole('button', { name: 'Done rating' }).click();
  await expect(prompt).toHaveCount(0);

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
  await prompt.getByRole('button', { name: 'Thumbs down' }).click();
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
