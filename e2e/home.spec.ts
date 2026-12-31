import { expect, test } from '@playwright/test';
import { fits } from './people';

test('features a turn-based daily game and labels daily games @phone', async ({ page }) => {
  await page.goto('/');
  const featured = page.locator('.featured h3');
  await expect(featured).toBeVisible();
  await expect(featured).not.toHaveText('Hop');
  expect(await fits(page)).toBe(true);

  await page.getByRole('link', { name: 'All daily games' }).click();
  const rows = page.locator('.rows .row');
  await expect(page.locator('.rows a[href="/play/hop"]')).toContainText('Daily');
  await expect(page.locator('.rows a[href="/play/sudoku"]')).toContainText('Daily');
  await expect(page.locator('.rows a[href="/play/blackjack"]')).toContainText(
    'Daily · 1–4 players',
  );
  await expect(rows.filter({ hasNotText: 'Daily' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove Daily game' }).click();
  await expect(featured).toBeVisible();
});
