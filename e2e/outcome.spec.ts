import { expect, type Page, test } from '@playwright/test';
import { choose, fits, startGame } from './people';

async function win(page: Page) {
  await page.goto('/play/tic-tac-toe');
  await choose(page, 'Opponent', 'person');
  await startGame(page);
  const game = page.frameLocator('iframe');
  for (const [r, c] of [
    [1, 1],
    [2, 1],
    [1, 2],
    [2, 2],
    [1, 3],
  ])
    await game.getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) }).click();
  await expect(page.getByRole('status')).toContainText('Player 1 won');
}

test('offers another game, settings, and something similar after a match @phone', async ({
  page,
}) => {
  await win(page);
  const again = page.getByRole('button', { name: 'Play again' });
  const change = page.getByRole('button', { name: 'Change settings' });
  const next = page.locator('.play-next');
  await expect(next.getByRole('heading', { name: 'Try next' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  const top = (b: typeof again) => b.evaluate((el: HTMLElement) => el.offsetTop);
  expect(await top(again)).toBe(await top(change));

  await again.click();
  await expect(next).toHaveCount(0);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();

  await win(page);
  const pick = next.locator('a.row');
  await expect(pick).toHaveCount(1);
  const to = await pick.getAttribute('href');
  expect(to).not.toBe('/play/tic-tac-toe');
  await pick.click();
  await expect(page).toHaveURL(new RegExp(`${to}$`));
  await expect(page.locator('.entry, .game-frame[data-ready]').first()).toBeVisible();
  await page.locator('.topbar a.back').click();
  await expect(page).toHaveURL(/\/play\/tic-tac-toe/);

  await win(page);
  const tag = next.getByRole('navigation', { name: 'More like this' }).getByRole('link').first();
  const list = await tag.getAttribute('href');
  await tag.click();
  await expect(page).toHaveURL(new RegExp(`${list}$`));
});

test('brings the result into view under a tall board', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await win(page);
  await expect(page.getByRole('button', { name: 'Play again' })).toBeInViewport({ ratio: 1 });
});

test('keeps the result usable when suggestions fail to load', async ({ page }) => {
  await page.route('**/api/games', (r) => r.fulfill({ status: 500, json: { error: 'Busy' } }));
  await win(page);
  await expect(page.locator('.play-next')).toBeHidden();
  await page.getByRole('button', { name: 'Change settings' }).click();
  await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
});
