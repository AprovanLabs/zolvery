import { expect, test } from '@playwright/test';

test('plays tic-tac-toe from the home page @phone', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('/');
  await page.getByRole('link', { name: 'Play' }).first().click();
  const game = page.frameLocator('iframe');
  const cell = (r: number, c: number) =>
    game.getByRole('button', { name: new RegExp(`Row ${r}, column ${c}`) });

  // Against the bot, which answers.
  await cell(2, 2).click();
  await expect(cell(2, 2)).toHaveAccessibleName(/X$/);
  await expect(game.getByRole('button', { name: /O$/ })).toHaveCount(1);

  // Two people on one device.
  if (isMobile) await page.getByRole('button', { name: 'Details' }).click();
  await page.getByLabel('Opponent').selectOption('person');
  await expect(game.getByText('Player 2')).toBeVisible();
  for (const [r, c] of [
    [1, 1],
    [2, 1],
    [1, 2],
    [2, 2],
    [1, 3],
  ])
    await cell(r, c).click();
  await expect(page.getByText('Player 1 won')).toBeVisible();

  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(game.getByRole('button', { name: /empty$/ })).toHaveCount(9);

  await page.getByRole('link', { name: 'Games' }).click();
  await expect(page.getByRole('heading', { name: 'Tic Tac Toe' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('explains a missing game', async ({ page }) => {
  await page.goto('/play/nothing-here');
  await expect(page.getByText("That didn't load")).toBeVisible();
});
