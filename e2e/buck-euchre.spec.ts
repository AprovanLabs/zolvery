import { expect, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/buck-euchre?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

test('plays a hand of Buck Euchre @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  const status = game.getByRole('status');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(game.getByRole('list', { name: /Scores/ }).getByRole('listitem')).toHaveCount(4);
  await expect(status).toHaveText('How many tricks will you take?');
  await expect(hand.getByRole('img')).toHaveCount(5);

  await game.getByRole('button', { name: 'Bid 5' }).click();
  await expect(status).toHaveText('You won the bid at 5. Name trump.');
  const before = await hand.getByRole('img').first().getAttribute('aria-label');
  await game.getByRole('button', { name: 'Swap for the widow' }).click();
  await expect(status).toHaveText('New hand. Now name trump.');
  await expect(hand.getByRole('img', { name: before! })).toHaveCount(0);
  await expect(hand.getByRole('img')).toHaveCount(5);
  await expect(game.getByRole('button', { name: 'Swap for the widow' })).toHaveCount(0);

  await game.getByRole('button', { name: /^Hearts/ }).click();
  await expect(status).toHaveText('Your lead.');
  await expect(game.locator('.e-bar')).toContainText('Hearts');

  const playable = hand.locator('button:enabled');
  for (let left = 5; left > 0; left--) {
    await expect(playable.first()).toBeVisible({ timeout: 10_000 });
    await expect(hand.getByRole('button')).toHaveCount(left);
    await playable.first().click();
    await expect(hand.getByRole('button')).toHaveCount(left - 1);
  }

  await expect(game.getByText(/Last hand:.*You bid 5/)).toBeVisible({ timeout: 10_000 });
  await expect(game.getByRole('list', { name: 'Score changes' }).getByRole('listitem')).toHaveCount(
    4,
  );
  await expect(game.locator('.e-bar')).toContainText('Hand 2');
  await expect(hand.getByRole('img')).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('plays Buck Euchre by keyboard', async ({ page }) => {
  const { game, errors } = await open(page);
  const status = game.getByRole('status');
  await game.getByRole('button', { name: 'Bid 1' }).focus();
  await page.keyboard.press('5');
  await expect(status).toHaveText('You won the bid at 5. Name trump.');
  await page.keyboard.press('s');
  await expect(status).toHaveText('Your lead.');
  await expect(game.locator('.e-bar')).toContainText('Spades');
  const cards = game.getByRole('group', { name: 'Your hand' }).getByRole('button');
  await cards.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(game.getByRole('img', { name: /^You: / })).toBeVisible();
  expect(errors).toEqual([]);
});
