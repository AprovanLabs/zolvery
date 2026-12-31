import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const cards = (game: FrameLocator) =>
  game.getByRole('group', { name: 'Your hand' }).locator('.z-card');
const mine = (game: FrameLocator) => game.locator('.z-status[data-turn]');
const tap = { position: { x: 10, y: 30 } };

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/cribbage?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(cards(game)).toHaveCount(6);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

async function fill(game: FrameLocator) {
  await cards(game).nth(0).click(tap);
  await cards(game).nth(1).click(tap);
  await game.getByRole('button', { name: 'Put in crib' }).click();
  await expect.poll(() => cards(game).count()).toBeLessThanOrEqual(4);
}

async function peg(game: FrameLocator) {
  await expect(mine(game)).toBeVisible({ timeout: 15_000 });
  const before = await cards(game).count();
  await game.locator('.z-hand button:enabled').first().click(tap);
  await expect(cards(game)).toHaveCount(before - 1);
}

test('plays a hand of Cribbage against the bot @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(mine(game)).toContainText('Choose two cards');
  await expect(game.getByRole('button', { name: 'Put in crib' })).toBeDisabled();
  await fill(game);
  for (let i = 0; i < 4; i++) await peg(game);
  await expect(game.locator('.cr-row')).toHaveCount(3, { timeout: 15_000 });
  await game.getByRole('button', { name: 'Deal hand 2' }).click();
  await expect(cards(game)).toHaveCount(6);
  await expect(mine(game)).toHaveText('Choose two cards for your crib.');
  expect(errors).toEqual([]);
});

test('offers the full game to 121', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Length', 'full');
  await expect(game.getByRole('img', { name: /^Pegboard to 121/ })).toBeVisible();
  await game.getByText('Scoring', { exact: true }).click();
  await expect(game.getByText('Go or last card')).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Cribbage at an online table', async ({ page, browser, baseURL }) => {
  const { ada, bo, host, away, close } = await seatTwo(page, browser, baseURL!, 'cribbage');
  await expect(mine(host)).toHaveText(`Choose two cards for ${bo}'s crib.`);
  await fill(host);
  await expect(host.getByRole('status')).toHaveText(`Waiting for ${bo} to choose…`);
  await fill(away);
  await peg(host);
  await expect(mine(away)).toContainText(`${ada} played`);
  await peg(away);
  await close();
});
