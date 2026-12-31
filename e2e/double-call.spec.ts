import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { seatTwo } from './people';

const card = (game: FrameLocator, n: number) =>
  game
    .getByRole('group', { name: 'Your hand' })
    .getByRole('button', { name: new RegExp(`^${n},`) });
const call = (game: FrameLocator, side: 'low' | 'high') =>
  game.getByRole('button', { name: new RegExp(`^Call ${side}`) });

async function play(game: FrameLocator, n: number, side: 'low' | 'high') {
  await card(game, n).click();
  await call(game, side).click();
}

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/double-call?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const status = game.getByRole('status');
  await expect(status).toHaveText('Pick a card to hide, then call theirs.');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status };
}

test('plays a full game of Double Call against the bot @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await call(game, 'high').click();
  await expect(status).toHaveText('First pick a card to hide.');

  await card(game, 7).click();
  await expect(status).toHaveText("Now call Bot's card.");
  await expect(game.getByRole('group', { name: 'Your card' }).getByLabel('7, high')).toBeVisible();
  await call(game, 'high').click();
  await expect(game.getByRole('region', { name: 'Round 1 revealed' })).toBeVisible();
  await expect(status).toContainText('Pick a card for round 2.', { timeout: 10_000 });

  await card(game, 7).click({ force: true });
  await expect(status).toHaveText('You already played the 7.');

  for (const n of [1, 2, 3, 4, 8]) {
    await play(game, n, n % 2 ? 'low' : 'high');
    if (n < 8) await expect(status).toContainText('Pick a card for', { timeout: 10_000 });
  }
  await expect(game.getByRole('region', { name: 'Round 6 revealed' })).toBeVisible({
    timeout: 10_000,
  });
  await expect(game.getByLabel(/^Round 1: You hid 7, called high/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Double Call by keyboard', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await card(game, 1).focus();
  await page.keyboard.press('5');
  await expect(card(game, 5)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(status).toHaveText('Pick a card to hide, then call theirs.');
  await page.keyboard.press('Enter');
  await expect(card(game, 1)).toHaveAttribute('aria-pressed', 'true');
  await call(game, 'low').focus();
  await page.keyboard.press('Enter');
  await expect(status).toContainText('round 2', { timeout: 10_000 });
  await page.keyboard.press('6');
  await expect(card(game, 6)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('h');
  await expect(status).toContainText('round 3', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('hides choices at an online Double Call table', async ({ page, browser, baseURL }) => {
  const { ada, bo, host, away, close } = await seatTwo(page, browser, baseURL!, 'double-call');
  await play(host, 7, 'low');
  await expect(host.getByRole('status')).toHaveText(`You called low. Waiting for ${bo}…`);
  const hidden = away.getByRole('group', { name: `${ada}'s card` });
  await expect(hidden.getByLabel('Hidden card')).toBeVisible();
  await expect(hidden.getByLabel('7, high')).toHaveCount(0);

  await play(away, 2, 'low');
  await expect(hidden.getByLabel('7, high')).toBeVisible();
  await expect(host.getByRole('status')).toHaveText('You took all 11. Pick a card for round 2.');
  await expect(away.getByRole('status')).toHaveText(`${ada} took all 11. Pick a card for round 2.`);
  await expect(call(away, 'high')).toHaveAccessibleName(`Call high. ${ada} has 5, 6, 8 left.`);
  await close();
});
