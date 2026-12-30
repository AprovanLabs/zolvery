import { expect, test } from '@playwright/test';
import { fits } from './people';

test('features a turn-based daily game and labels daily games @phone', async ({ page }) => {
  await page.goto('/');
  const featured = page.locator('.featured h3');
  await expect(featured).toBeVisible();
  await expect(featured).not.toHaveText('Hop');
  await expect(page.locator('.rows a[href="/play/hop"]')).toContainText('Daily');
  expect(await fits(page)).toBe(true);

  await page
    .getByRole('group', { name: 'Filter games' })
    .getByRole('button', { name: 'Daily' })
    .click();
  const rows = page.locator('.rows .row');
  await expect(page.locator('.rows a[href="/play/sudoku"]')).toContainText('Daily');
  await expect(page.locator('.rows a[href="/play/blackjack"]')).toContainText(
    'Daily · 1–4 players',
  );
  await expect(rows.filter({ hasNotText: 'Daily' })).toHaveCount(0);
});
