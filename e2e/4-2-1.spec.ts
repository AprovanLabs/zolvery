import { expect, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/4-2-1?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-board')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

test('keeps a die, rolls again, and stops @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  const stop = game.getByRole('button', { name: 'Stop here' });
  const table = game.locator('.q-table');
  // A 4-2-1 on the first roll ends the turn by itself.
  await expect(stop.or(table.getByText(/Best|Won/))).toBeVisible();
  if (await stop.isVisible()) {
    await expect(table).toContainText('Stop now: 1 roll each');
    await game.locator('button.z-die').first().click();
    await game.getByRole('button', { name: 'Roll 2' }).click();
    await expect(table).toContainText(/Stop now: 2 rolls each|Best|Won/);
    if ((await table.textContent())!.includes('Stop now')) await stop.click();
  }
  // The loser opens the next round, so the table soon clears.
  await expect(game.getByText(/Round 2|won with/).first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('shows the ranking and stops by keyboard', async ({ page }) => {
  const { game, errors } = await open(page);
  await game.getByText('Ranking of rolls').click();
  await expect(game.getByText('Three of a kind', { exact: true }).last()).toBeVisible();
  const stop = game.getByRole('button', { name: 'Stop here' });
  const table = game.locator('.q-table');
  await expect(stop.or(table.getByText(/Best|Won/))).toBeVisible();
  if (await stop.isVisible()) {
    await stop.focus();
    await page.keyboard.press('s');
  }
  await expect(table).toContainText(/Best|Won/);
  expect(errors).toEqual([]);
});
