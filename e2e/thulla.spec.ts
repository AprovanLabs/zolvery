import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { choose, signIn, startGame, toSetup, unique } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/play/thulla?mode=local');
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
  await expect(mine(game)).toBeVisible({ timeout: 20_000 });
  const held = await hand(game).locator('.z-card').count();
  await hand(game)
    .locator('button:enabled')
    .first()
    .click({ position: { x: 8, y: 24 } });
  await expect.poll(() => hand(game).locator('.z-card').count()).not.toBe(held);
}

test('plays Thulla against bots @phone', async ({ page }) => {
  test.setTimeout(60_000);
  const { game, errors } = await open(page);
  await expect(game.locator('.z-seat')).toHaveCount(3);
  for (let i = 0; i < 4; i++) await act(game);
  await expect(game.locator('.z-bout').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('seats eight players', async ({ page }) => {
  const { game, errors } = await open(page);
  await toSetup(page);
  await choose(page, 'Players', '8');
  await startGame(page);
  await expect(game.locator('.z-seat')).toHaveCount(8);
  await act(game);
  expect(errors).toEqual([]);
});

test('plays Thulla online with a bot in the third seat', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const other = await browser.newContext({ baseURL });
  const guest = await other.newPage();
  await signIn(page.request, unique('ada'));
  await signIn(guest.request, unique('bo'));
  await page.goto('/play/thulla?mode=online');
  await page.getByRole('button', { name: 'Open a table' }).click();
  await guest.goto(await page.getByLabel('Invite link').inputValue());
  await guest.getByRole('button', { name: 'Join table' }).click();
  await expect(page.getByRole('heading', { name: /^Players 2 of/ })).toBeVisible();
  await choose(page, 'Computer players', 'medium');
  await page.getByRole('button', { name: /^Start with/ }).click();
  const host = page.frameLocator('iframe');
  const away = guest.frameLocator('iframe');
  for (const g of [host, away]) await expect(g.locator('.z-seat')).toHaveCount(3);
  for (let i = 0; i < 2; i++) {
    await expect
      .poll(async () => (await mine(host).count()) + (await mine(away).count()), {
        timeout: 20_000,
      })
      .toBe(1);
    await act((await mine(host).count()) ? host : away);
  }
  await other.close();
});
