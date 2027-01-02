import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame, toSetup } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/own-trumps?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(hand(game).locator('.z-card').first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

const hand = (game: FrameLocator) => game.getByRole('group', { name: 'Your hand' });
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');

async function act(game: FrameLocator) {
  await expect(mine(game)).toBeVisible({ timeout: 15_000 });
  const status = game.getByRole('status');
  const said = (await status.textContent())!;
  const before = await game.locator('.z-seat-score').allTextContents();
  const cards = hand(game).locator('button:enabled');
  if (await cards.count()) await cards.first().click({ position: { x: 8, y: 24 } });
  else await game.getByRole('button', { name: /^Take / }).click();
  await expect
    .poll(
      async () =>
        (await status.textContent()) !== said ||
        (await game.locator('.z-seat-score').allTextContents()).join() !== before.join(),
    )
    .toBe(true);
}

test('plays Own Trumps against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(game.locator('.z-seat').getByRole('img', { name: /are trumps/ })).toHaveCount(2);
  for (let i = 0; i < 6; i++) await act(game);
  await expect(mine(game)).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('seats four players', async ({ page }) => {
  const { game, errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Players', '4');
  await startGame(page);
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await act(game);
  expect(errors).toEqual([]);
});

test('plays Own Trumps at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'own-trumps', false, true);
  await expect(hand(away).locator('.z-card').first()).toBeVisible();
  await expect.poll(async () => (await mine(host).count()) + (await mine(away).count())).toBe(1);
  const [first, second] = (await mine(host).count()) ? [host, away] : [away, host];
  await act(first);
  await expect(mine(second)).toBeVisible();
  const held = await hand(second).locator('.z-card').count();
  await second.getByRole('button', { name: 'Take 1 card' }).click();
  await expect(hand(second).locator('.z-card')).toHaveCount(held + 1);
  await expect(mine(first)).toBeVisible();
  await close();
});
