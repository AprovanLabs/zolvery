import { expect, type FrameLocator, type Locator, test } from '@playwright/test';
import { choose, startGame } from './people';

const plots = (game: FrameLocator) =>
  game.locator('.sb-cell:not([aria-disabled])[aria-label^="Plot"]');
const gates = (game: FrameLocator) =>
  game.locator('.sb-cell:not([aria-disabled])[aria-label^="Gate"]');
const status = (game: FrameLocator) => game.getByRole('status');
const overflow = (game: FrameLocator) =>
  game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
const fixed = async (game: FrameLocator, l: Locator) =>
  game.locator(`[data-cell="${await l.getAttribute('data-cell')}"]`);

test('plants a field and flips a gate in Slybrook @phone', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/slybrook?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(status(game)).toHaveText(/Plant a field by the river/);
  await expect(game.getByText('Turn 1 of 8')).toBeVisible();
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  const valley = game.getByRole('group', { name: 'Valley' });
  const before = await valley.boundingBox();

  const plot = await fixed(game, plots(game).and(game.locator('.sb-live')).first());
  if (isMobile) {
    await plot.tap();
    await expect(game.getByRole('button', { name: 'Plant for 1 point' })).toBeVisible();
    await game.getByRole('button', { name: 'Cancel' }).tap();
    await expect(status(game)).toHaveText(/Plant a field/);
    await plot.tap();
    await game.getByRole('button', { name: 'Plant for 1 point' }).tap();
  } else {
    await plot.hover();
    await expect(status(game)).toHaveText('Plant for 1 point.');
    await plot.click();
  }
  await expect(plot).toHaveAccessibleName(/^Your field/);
  await expect(game.locator('.z-seat').first()).toContainText('3 fields left');
  await expect(game.getByText('Turn 2 of 8')).toBeVisible({ timeout: 10_000 });
  expect(await valley.boundingBox()).toEqual(before);

  const gate = await fixed(game, gates(game).first());
  const was = /sends water (\w+)/.exec((await gate.getAttribute('aria-label'))!)![1];
  if (isMobile) {
    await gate.tap();
    await expect(gate).not.toHaveAccessibleName(new RegExp(`sends water ${was}`));
    await gate.tap();
  } else await gate.click();
  await expect(game.getByText('Turn 3 of 8')).toBeVisible({ timeout: 10_000 });
  await expect(gate).not.toHaveAccessibleName(new RegExp(`sends water ${was}`));
  expect(errors).toEqual([]);
});

test('plays Slybrook to the end with four players @phone', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/slybrook');
  await choose(page, 'Players', '4');
  await startGame(page);
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
  for (let t = 1; t <= 8; t++) {
    await expect(game.getByText(`Turn ${t} of 8`)).toBeVisible({ timeout: 15_000 });
    await expect(gates(game).first()).toBeAttached({ timeout: 15_000 });
    const target = t <= 4 ? plots(game).first() : gates(game).first();
    await target.focus();
    await page.keyboard.press('Enter');
  }
  await expect(game.locator('.z-seat').first()).toContainText('on river', { timeout: 15_000 });
  await expect(page.getByText(/(Won|Tied).*points?/).first()).toBeVisible({ timeout: 15_000 });
  await expect(game.locator('[aria-label^="Your field"]')).toHaveCount(4);
  expect(await overflow(game)).toBeLessThanOrEqual(0);
});
