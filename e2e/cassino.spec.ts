import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/cassino?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.getByText('Hand 1 of 6')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const hand = (game: FrameLocator) => game.locator('.z-hand .z-card');
const can = (game: FrameLocator) => game.locator('.z-hand button:enabled');
const go = (game: FrameLocator) => game.locator('.cs-go[data-tone="accent"]');

async function turn(game: FrameLocator) {
  await can(game).first().click({ timeout: 10_000 });
  await go(game).click();
}

test('plays Cassino against the bot @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(hand(game)).toHaveCount(4);
  await expect(game.locator('.z-cardgroup')).toHaveCount(4);
  await expect(status).toHaveText('Your turn. Pick a card to play.');

  await can(game).first().click();
  await expect(game.locator('.z-hand [aria-pressed="true"]')).toHaveCount(1);
  await go(game).click();
  await expect(hand(game)).toHaveCount(3);
  await expect(can(game).first()).toBeVisible({ timeout: 10_000 });
  await expect(status).toContainText('Your turn.');
  expect(errors).toEqual([]);
});

test('finishes a deal of Cassino', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  const done = game.locator('.cs-scores');
  for (let i = 0; i < 30 && !(await done.isVisible()); i++) {
    await expect(can(game).first().or(done)).toBeVisible({ timeout: 10_000 });
    if (await done.isVisible()) break;
    await turn(game);
    await expect(go(game)).toHaveCount(0);
  }
  await expect(done).toContainText('Most cards');
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Cassino by keyboard in a longer match', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Length', 'eleven');
  await expect(game.getByText('First to 11')).toBeVisible();
  await can(game).first().focus();
  await page.keyboard.press('Enter');
  await expect(go(game)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(go(game)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await go(game).focus();
  await page.keyboard.press('Enter');
  await expect(hand(game)).toHaveCount(3);
  await expect(status).toContainText('Your turn.');
  await expect(can(game).first()).toBeFocused();
  expect(errors).toEqual([]);
});

test('plays Cassino at an online table', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'cassino');
  await expect(hand(host)).toHaveCount(4);
  await expect(hand(away)).toHaveCount(4);
  await expect(away.getByRole('status')).toContainText('Waiting…');
  await expect(can(away)).toHaveCount(0);
  await can(host).first().click();
  await host.getByRole('button', { name: 'Lay down' }).click();
  await expect(away.locator('.z-cardgroup')).toHaveCount(5);
  await expect(host.getByRole('status')).toContainText('Waiting…');
  await turn(away);
  await expect(hand(away)).toHaveCount(3);
  await expect(can(host).first()).toBeVisible();
  await close();
});
