import { expect, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/unseat?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(8);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    hand,
    errors,
    cards: hand.getByRole('button'),
    status: game.getByRole('status'),
  };
}

test('plays Unseat against the bot @phone', async ({ page }) => {
  const { game, hand, cards, errors, status } = await open(page);
  await expect(status).toHaveText(/Beat a top card|cover one/);
  await expect(game.getByRole('region', { name: /^Red pile/ })).toBeVisible();
  await expect(game.getByRole('region', { name: /^Black pile/ })).toBeVisible();
  const label = (await cards.first().getAttribute('aria-label'))!;
  const took = label.match(/takes (\d+ points)/);
  await cards.first().click();
  await expect(hand.locator('.z-card')).toHaveCount(7);
  await expect(game.locator('.z-seat-score').first()).toHaveText(
    took ? took[1].split(' ')[0] : '0',
  );
  await expect(cards).toHaveCount(7, { timeout: 10_000 });
  await expect(status).toHaveText(/took|covered/);
  expect(errors).toEqual([]);
});

test('finishes a match of Unseat', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, hand, cards, errors } = await open(page);
  for (let n = 8; n > 0; n--) {
    await expect(cards).toHaveCount(n, { timeout: 10_000 });
    await cards.first().click();
    await expect(hand.locator('.z-card')).toHaveCount(n - 1);
  }
  await expect(game.getByText('Hand 1 scored')).toBeVisible({ timeout: 10_000 });
  await game.getByRole('button', { name: 'Deal hand 2' }).click();
  await expect(game.getByText('Hand 2 of 2')).toBeVisible();
  // The bot starts the second hand.
  for (let n = 8; n > 0; n--) {
    await expect(cards).toHaveCount(n, { timeout: 10_000 });
    await cards.last().click();
    await expect(hand.locator('.z-card')).toHaveCount(n - 1);
  }
  await expect(game.getByText('Final scores')).toBeVisible();
  await expect(game.getByRole('table', { name: 'Scores' })).toContainText('Total');
  expect(errors).toEqual([]);
});

test('plays Unseat by keyboard and offers longer matches', async ({ page }) => {
  const { game, hand, cards, errors } = await open(page);
  await cards.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(cards.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(hand.locator('.z-card')).toHaveCount(7);
  await expect(cards.nth(1)).toBeFocused({ timeout: 10_000 });

  const name = (await cards.first().getAttribute('aria-label'))!;
  const ranks = '_ _ Two Three Four Five Six Seven Eight Nine'.split(' ');
  await page.keyboard.press(String(ranks.indexOf(name.split(' ')[0])));
  await expect(hand.locator('.z-card')).toHaveCount(6);

  await reconfigure(page, 'Length', 'four');
  await expect(game.getByText('Hand 1 of 4')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Unseat at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'unseat');
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  const mine = host.getByRole('group', { name: 'Your hand' }).locator('.z-card');
  const theirs = away.getByRole('group', { name: 'Your hand' }).locator('.z-card');
  await expect(theirs).toHaveCount(8);
  await expect(away.getByRole('button')).toHaveCount(0);
  const names = (l: typeof mine) =>
    l.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.split(',')[0]));
  expect(new Set([...(await names(mine)), ...(await names(theirs))]).size).toBe(16);

  await mine.first().click();
  await expect(away.getByRole('status')).toContainText(ada);
  await away.getByRole('button').first().click();
  await expect(host.getByRole('button')).toHaveCount(7);
  await close();
});
