import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, slug: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  // These tests cover the games themselves, so they run on the device.
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

test('plays a round of Yatzy @phone', async ({ page }) => {
  const { game, errors } = await open(page, 'yatzy');
  const roll = game.getByRole('button', { name: /Roll/ });
  await roll.click();
  const dice = game.getByRole('button', { name: /Die showing/ });
  await expect(dice).toHaveCount(5);

  // Wrapped dice still alternate their tilt.
  await expect(game.locator('.z-die[data-flip]')).toHaveCount(2);
  await expect(dice.nth(1)).toHaveAttribute('data-flip');
  await dice.first().click();
  await expect(dice.first()).toHaveAttribute('aria-pressed', 'true');
  const kept = await dice.first().getAttribute('aria-label');
  await roll.click();
  await expect(roll).toContainText('1 left');
  await expect(dice.first()).toHaveAttribute('aria-label', kept!);
  await roll.click();
  await expect(roll).toBeDisabled();

  await game.getByRole('button', { name: /^Chance/ }).click();
  await game.getByRole('button', { name: /^Score \d+ in Chance/ }).click();
  await expect(game.getByText('Round 2 of 15')).toBeVisible({ timeout: 10_000 });
  await expect(game.getByRole('status')).toContainText(/Bot scored \d+ in/);
  await expect(roll).toBeEnabled();
  expect(errors).toEqual([]);
});

test('passes the dice between two people in Yatzy', async ({ page }) => {
  const { game, errors } = await open(page, 'yatzy');
  await page.getByLabel('Opponent').selectOption('person');
  await expect(game.getByRole('status')).toHaveText('Player 1, roll the dice.');
  await game.getByRole('button', { name: /Roll/ }).click();
  await expect(game.getByRole('status')).toContainText("Player 1's turn");
  await page.keyboard.press('1');
  await expect(game.getByRole('button', { name: /Die showing/ }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await game.getByRole('button', { name: /^Chance/ }).click();
  await game.getByRole('button', { name: /^Score/ }).click();
  await expect(game.getByRole('status')).toContainText(/Player 1 scored \d+ in Chance/);
  expect(errors).toEqual([]);
});

test('seats one or four players in Yatzy @phone', async ({ page, isMobile }) => {
  const { game, errors } = await open(page, 'yatzy');
  if (isMobile) await page.getByRole('button', { name: /^(Details|Scores)$/ }).click();
  const seats = game.locator('.z-seat');
  await page.getByLabel('Seats').selectOption('4');
  await expect(seats).toHaveCount(4);
  await expect(seats.last()).toContainText('Bot 3');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await page.getByLabel('Seats').selectOption('1');
  await expect(seats).toHaveCount(1);
  await game.getByRole('button', { name: /Roll/ }).click();
  await game.getByRole('button', { name: /^Chance/ }).click();
  await game.getByRole('button', { name: /^Score/ }).click();
  await expect(game.getByText('Round 2 of 15')).toBeVisible();
  await expect(game.getByRole('status')).toHaveText('Roll the dice to start the round.');
  expect(errors).toEqual([]);
});

test('plays Lettered to the end @phone', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { game, errors } = await open(page, 'lettered');
  const status = game.getByRole('status');
  const key = (k: string) => game.getByRole('button', { name: new RegExp(`^${k}(,|$)`) });
  const guess = async (word: string) => {
    if (isMobile) {
      for (const k of word.toUpperCase()) await key(k).click();
      await key('Enter').click();
    } else {
      await page.keyboard.type(word);
      await page.keyboard.press('Enter');
    }
  };

  await key('Enter').click();
  await expect(status).toHaveText('Enter five letters');
  await guess('qqqqq');
  await expect(status).toHaveText("QQQQQ isn't in the word list");
  for (let i = 0; i < 5; i++) await key('Delete').click();

  const over = page.getByRole('button', { name: 'Play again' });
  const words = ['crane', 'pilot', 'dumpy', 'whisk', 'fjord', 'bogey'];
  for (const [i, word] of words.entries()) {
    await guess(word);
    await expect(
      game.getByRole('region', { name: `Guess ${i + 1}` }).locator('[data-mark]'),
    ).toHaveCount(5);
    if (await over.isVisible()) break;
  }
  await expect(page.getByText(/Solved in|Out of guesses/)).toBeVisible();
  if (await page.getByText('Out of guesses').isVisible())
    await expect(status).toHaveText(/^The word was [A-Z]{5}$/);
  await expect(key('Enter')).toHaveCount(0);
  await over.click();
  await expect(status).toHaveText('Find the secret five-letter word.');
  expect(errors).toEqual([]);
});

test('practices Poetry Slam @phone', async ({ page }) => {
  const { game, errors } = await open(page, 'poetry-slam');
  const field = game.getByLabel('Your haiku');
  await field.fill('an old silent pond a frog');
  await expect(game.getByRole('status')).toHaveText('5 syllables to go in line 2.');
  await expect(game.getByRole('img', { name: 'Line 1: 5 of 5' })).toBeVisible();
  await field.fill('an old silent pond a frog jumps into the pond splash silence again');
  await game.getByRole('button', { name: 'Finish haiku' }).click();
  await expect(page.getByText('Practice haiku finished')).toBeVisible();
  await game.getByRole('button', { name: 'See examples' }).click();
  await expect(game.locator('.p-example')).toHaveCount(3);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(field).toHaveValue('');
  expect(errors).toEqual([]);
});
