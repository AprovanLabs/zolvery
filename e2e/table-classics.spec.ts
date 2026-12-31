import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';

async function open(page: Page, slug: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/${slug}?mode=local`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-board')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const tap = (card: Locator) => card.click({ position: { x: 10, y: 30 } });
const button = (game: FrameLocator, name: string | RegExp) => game.getByRole('button', { name });

test('bids and plays a trick of Spades @phone', async ({ page }) => {
  const { game, errors, status } = await open(page, 'spades');
  await expect(status).toHaveText('How many tricks will you take?');
  await button(game, 'Bid 3').click();
  await button(game, 'Confirm 3').click();
  await expect(status).toHaveText('Your lead.', { timeout: 10_000 });
  const hand = game.getByRole('group', { name: 'Your hand' });
  await tap(hand.locator('button:enabled').first());
  await expect(hand.locator('.z-card')).toHaveCount(12);
  await expect(hand.locator('button:enabled').first()).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('orders up and plays in Euchre @phone', async ({ page }) => {
  const { game, errors, status } = await open(page, 'euchre');
  await button(game, 'Order up').click();
  await expect(status).toHaveText('Your lead.', { timeout: 10_000 });
  await expect(game.locator('.z-bar')).toContainText('You called');
  const hand = game.getByRole('group', { name: 'Your hand' });
  await tap(hand.locator('button:enabled').first());
  await expect(hand.locator('.z-card')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('draws and discards in Rummy 500 @phone', async ({ page }) => {
  const { game, errors, status } = await open(page, 'rummy-500');
  await expect(status).toContainText('Draw');
  await game.getByRole('button', { name: 'Draw', exact: true }).click();
  const hand = game.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(14);
  await tap(hand.getByRole('button').first());
  await button(game, 'Discard').click();
  await expect(hand.locator('.z-card')).toHaveCount(13);
  await expect(button(game, /^(Draw|End hand)$/)).toBeEnabled({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('makes a claim in I Doubt It @phone', async ({ page }) => {
  const { game, errors, status } = await open(page, 'i-doubt-it');
  await expect(status).toHaveText('Choose cards to play as aces.');
  await tap(game.getByRole('group', { name: 'Your hand' }).getByRole('button').first());
  await button(game, 'Claim one ace').click();
  await expect(status).toContainText(/Doubt it|fours|took/, { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test("bids and calls in Liar's Dice @phone", async ({ page }) => {
  const { game, errors, status } = await open(page, 'liars-dice');
  await expect(status).toContainText('Open with a bid');
  await button(game, 'More dice').click();
  await button(game, /^Bid 3 /).click();
  const call = button(game, 'Call bluff');
  const next = button(game, 'Next round');
  await expect(async () => {
    expect((await call.isEnabled()) || (await next.isVisible())).toBe(true);
  }).toPass({ timeout: 10_000 });
  if (!(await next.isVisible())) await call.click();
  await expect(status).toContainText(/There w/);
  await next.click();
  await expect(game.locator('.z-bar')).toContainText('Round 2', { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('rolls and banks in Ones and Fives @phone', async ({ page }) => {
  const { game, errors, status } = await open(page, 'ones-and-fives');
  const roll = button(game, 'Roll');
  const dice = game.locator('.f-dice button:enabled');
  for (let i = 0; i < 4; i++) {
    await roll.click({ timeout: 15_000 });
    await expect(status).toHaveText(/Keep dice|keep them|busted|rolling/);
    if (await dice.count()) break;
  }
  await dice.first().click();
  await button(game, /^Bank \d/).click();
  await expect(game.locator('.z-seat').first()).toContainText('+');
  expect(errors).toEqual([]);
});
