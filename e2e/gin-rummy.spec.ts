import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const cards = (game: FrameLocator) => hand(game).locator('.z-card');
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');
const pile = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name}:`) });

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/gin-rummy?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(cards(game)).toHaveCount(10);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

async function discard(game: FrameLocator) {
  await expect(cards(game)).toHaveCount(11);
  await hand(game)
    .locator('button:enabled')
    .last()
    .click({ position: { x: 10, y: 30 } });
  await expect(mine(game)).toContainText('Discarding');
  await game.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(cards(game)).toHaveCount(10);
}

test('plays Gin Rummy against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(mine(game)).toContainText('or pass?');
  await game.getByRole('button', { name: 'Take card' }).click();
  await discard(game);
  for (let i = 0; i < 2; i++) {
    await expect(mine(game)).toContainText('Draw a card.', { timeout: 15_000 });
    await pile(game, 'Stock').click();
    await discard(game);
  }
  await expect(mine(game).or(game.locator('.gr-recap'))).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('offers a match to 100 points', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Length', 'hundred');
  await expect(game.getByText('First to 100')).toBeVisible();
  await expect(game.locator('.z-seat-score')).toHaveText(['0', '0']);
  expect(errors).toEqual([]);
});

test('plays Gin Rummy at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'gin-rummy');
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  await expect(cards(away)).toHaveCount(10);
  await host.getByRole('button', { name: 'Pass' }).click();
  await away.getByRole('button', { name: 'Pass' }).click();
  await expect(mine(host)).toHaveText('Both passed. Draw from the stock.');
  await pile(host, 'Stock').click();
  await expect(away.getByRole('status')).toHaveText(`${ada} drew a card.`);
  await discard(host);
  await expect(mine(away)).toContainText(`${ada} discarded`);
  await pile(away, 'Discard pile').click();
  await discard(away);
  await close();
});
