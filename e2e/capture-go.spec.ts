import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/capture-go?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const point = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name},`) });

async function play(game: FrameLocator, line: string) {
  for (const n of line.split(' ')) {
    await point(game, n).click();
    await expect(point(game, n)).toHaveAccessibleName(/stone/);
  }
}

test('plays Capture Go against the bot @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toHaveText('Your turn. Surround one stone to win.');
  await play(game, 'd4');
  await expect(game.getByRole('button', { name: /white stone.*last move/ })).toHaveCount(1, {
    timeout: 10_000,
  });
  await expect(status).toContainText('Your turn.');
  expect(errors).toEqual([]);
});

test('captures a stone to win Capture Go @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await play(game, 'b1 a1');
  await expect(point(game, 'a1')).toHaveAccessibleName('a1, white stone, 1 liberty, last move');
  await expect(status).toContainText('A capture is open.');
  await expect(point(game, 'a2')).toHaveAccessibleName('a2, empty, capture here');
  await point(game, 'a2').focus();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText('Player 1 captured 1 stone.');
  await expect(point(game, 'a1')).toHaveAccessibleName('a1, captured');
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('explains forbidden points in a longer game of Capture Go', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await reconfigure(page, 'To win', 'three');
  await play(game, 'b1 g7 a2');
  await point(game, 'a1').click();
  await expect(status).toContainText('no open points');
  await game.getByRole('button', { name: 'Pass' }).click();
  await expect(status).toContainText('Player 2 passed.');
  await game.getByRole('button', { name: 'Pass' }).click();
  await expect(status).toHaveText("Both players passed. It's a draw.");
  expect(errors).toEqual([]);
});

test('plays Capture Go at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'capture-go');
  await expect(away.getByRole('status')).toHaveText(`${ada} is playing…`);
  await play(host, 'c3');
  await expect(point(away, 'c3')).toHaveAccessibleName(/black stone/);
  await play(away, 'e5');
  await expect(point(host, 'e5')).toHaveAccessibleName(/white stone/);
  await close();
});
