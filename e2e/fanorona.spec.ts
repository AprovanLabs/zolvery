import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/fanorona?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const point = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name},`) });
const counts = (game: FrameLocator) => game.locator('.fn-count');

async function go(game: FrameLocator, a: string, b: string) {
  await point(game, a).click();
  await point(game, b).click();
}

test('plays Fanorona against the bot @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(counts(game)).toHaveText(['12', '12']);
  await point(game, 'a1').click();
  await expect(status).toContainText('cannot capture');
  await point(game, 'c2').click();
  await expect(point(game, 'c3')).toHaveAccessibleName('c3, empty, capture here');
  await point(game, 'c3').click();
  await expect(point(game, 'c2')).toHaveAccessibleName(/empty/);
  await expect(status).toContainText(/^You captured 2|^.* captured \d/, { timeout: 10_000 });
  await expect(game.locator('.z-status[data-turn]')).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('chains captures in Fanorona @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await go(game, 'c2', 'c3');
  await expect(status).toHaveText('Player 1 captured 2. Player 2 must capture.');
  await point(game, 'd4').focus();
  await page.keyboard.press('Enter');
  await point(game, 'c5').focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Captured 1. Keep going or end your turn.');
  await point(game, 'c4').click();
  await expect(counts(game)).toHaveText(['10', '10']);
  await expect(status).toContainText('Player 2 captured 2.');
  await go(game, 'b3', 'c3');
  await expect(status).toContainText('Choose which pieces to take.');
  await point(game, 'd3').click();
  await expect(point(game, 'd3')).toHaveAccessibleName(/empty/);
  await game.getByRole('button', { name: 'End turn' }).click();
  await expect(status).toContainText('Player 1 captured 1.');
  expect(errors).toEqual([]);
});

test('offers the full Fanorona board', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Board', 'full');
  await expect(counts(game)).toHaveText(['22', '22']);
  await go(game, 'e2', 'e4');
  await expect(point(game, 'e3')).toHaveAccessibleName(/Your piece/);
  expect(errors).toEqual([]);
});

test('plays Fanorona at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'fanorona');
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  await go(host, 'c2', 'c3');
  await expect(away.getByRole('status')).toHaveText(`${ada} captured 2. You must capture.`);
  await go(away, 'd4', 'c5');
  await away.getByRole('button', { name: 'End turn' }).click();
  await expect(counts(host)).toHaveText(['11', '10']);
  await close();
});
