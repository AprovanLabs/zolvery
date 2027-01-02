import { expect, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/past-thirty?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-board')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

test('keeps dice and finishes a turn @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toContainText('Choose at least one die');
  const dice = game.locator('button.z-die');
  await expect(dice).toHaveCount(6);
  await expect(game.getByRole('button', { name: 'Roll again' })).toBeDisabled();

  await dice.first().click();
  await game.getByRole('button', { name: 'Roll 5' }).click();
  await expect(game.locator('.z-reroll-locked')).toHaveCount(1);
  await expect(dice).toHaveCount(5);

  await game.getByRole('button', { name: /^Keep all/ }).click();
  await game.getByRole('button', { name: /^(Take|Stop at) \d/ }).click();
  // A total above 30 goes on to hunt, and then the bot plays.
  await expect(status).toContainText('Choose at least one die', { timeout: 25_000 });
  await expect(game.getByText('Round 2 of 5')).toBeVisible();
  expect(errors).toEqual([]);
});

test('chooses dice by keyboard', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toContainText('Choose at least one die');
  await game.locator('button.z-die').first().focus();
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await expect(game.getByRole('button', { name: 'Roll 4' })).toBeEnabled();
  await page.keyboard.press('r');
  await expect(game.locator('.z-reroll-locked')).toHaveCount(2);
  expect(errors).toEqual([]);
});
