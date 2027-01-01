import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

/** Leaves the piece on f4 with two captures. */
const OPENING = ['f2-e3', 'b5-b4', 'e3-f4', 'b4-c3'];

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/surakarta?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

const point = (game: FrameLocator, name: string) =>
  game.getByRole('button', { name: new RegExp(`^${name},`) });
const scores = (game: FrameLocator, a: number, b: number, of = 6) =>
  expect(game.locator('.sk-score')).toHaveText([`${a}/${of}`, `${b}/${of}`]);
const routes = (game: FrameLocator) => game.locator('.z-trail-layer');

async function go(game: FrameLocator, ...moves: string[]) {
  for (const m of moves) {
    const [a, b] = m.split('-');
    await point(game, a).click();
    await point(game, b).click();
    await expect(point(game, a)).toHaveAccessibleName(/empty/);
  }
}

test('plays Surakarta against the bot @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await scores(game, 0, 0);
  await expect(status).toBeInViewport();
  const press = (n: string) => (isMobile ? point(game, n).tap() : point(game, n).click());
  await press('c1');
  await expect(status).toContainText('boxed in');
  await press('c2');
  await expect(point(game, 'c3')).toHaveAccessibleName('c3, empty, move here');
  await press('c3');
  await expect(point(game, 'c2')).toHaveAccessibleName(/empty/);
  await expect(game.locator('.z-status[data-turn]')).toBeVisible({ timeout: 10_000 });
  await expect(game.locator('.z-cell[data-last][aria-label*="Your"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('shows and makes captures around the loops @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await go(game, ...OPENING);
  await expect(status).toContainText('Pick a marked piece to capture.');
  await expect(point(game, 'f4')).toHaveAccessibleName(/can capture/);
  await point(game, 'f4').click();
  await expect(game.locator('[data-mark="ring"]')).toHaveCount(2);
  await expect(routes(game)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(routes(game)).toHaveCount(0);
  // Pressing the target first picks up the piece that can take it.
  await point(game, 'c6').click();
  await expect(point(game, 'f4')).toHaveAttribute('aria-pressed', 'true');
  await point(game, 'c6').click();
  await scores(game, 1, 0);
  await expect(status).toContainText('captured a piece');
  await expect(routes(game)).toBeVisible();
  expect(errors).toEqual([]);
});

test('moves by keyboard and ends a repeated game', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await point(game, 'c2').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await expect(point(game, 'c3')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(point(game, 'c3')).toHaveAccessibleName(/piece/);
  await go(game, 'c5-c4', 'c3-c2', 'c4-c5');
  await go(game, 'c2-c3', 'c5-c4', 'c3-c2', 'c4-c5');
  await go(game, 'c2-c3');
  await expect(status).toHaveText('Same position three times. A draw.');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(point(game, 'c3')).toHaveAccessibleName(/empty/);
  expect(errors).toEqual([]);
});

test('offers the full game of Surakarta', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Captures to win', 'classic');
  await scores(game, 0, 0, 12);
  expect(errors).toEqual([]);
});

test('plays Surakarta at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'surakarta');
  // Each player sees their own pieces at the bottom.
  const low = (await point(host, 'c2').boundingBox())!;
  const high = (await point(host, 'c5').boundingBox())!;
  expect(low.y).toBeGreaterThan(high.y);
  const flipped = (await point(away, 'c5').boundingBox())!;
  expect(flipped.y).toBeGreaterThan((await point(away, 'c2').boundingBox())!.y);
  await go(host, 'c2-c3');
  await expect(point(away, 'c3')).toHaveAccessibleName(/piece/);
  await go(away, 'c5-c4');
  await expect(point(host, 'c4')).toHaveAccessibleName(/piece/);
  await close();
});
