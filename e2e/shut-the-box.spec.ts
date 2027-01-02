import { expect, type FrameLocator, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/shut-the-box?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  await expect(game.locator('.z-board')).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

/** Tiles that add up to the roll on screen. */
async function answer(game: FrameLocator) {
  const total = Number(await game.locator('.z-dice-total').textContent());
  const tiles = (await game.locator('button.b-tile').allTextContents()).map(Number);
  const find = (from: number, left: number): number[] | null => {
    if (!left) return [];
    for (let i = from; i < tiles.length; i++) {
      if (tiles[i] > left) continue;
      const rest = find(i + 1, left - tiles[i]);
      if (rest) return [tiles[i], ...rest];
    }
    return null;
  };
  return { total, tiles: find(0, total)! };
}

test('shuts tiles and plays a round @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toContainText('Choose tiles');
  const first = await answer(game);
  await expect(game.getByRole('button', { name: `Shut 0 of ${first.total}` })).toBeDisabled();
  for (const n of first.tiles) await game.getByRole('button', { name: `Tile ${n}` }).click();
  await game.getByRole('button', { name: `Shut ${first.tiles.join(' + ')}` }).click();
  await expect(game.getByLabel(`Tile ${first.tiles[0]}, shut`)).toBeVisible();

  for (let i = 0; i < 9; i++) {
    await expect(status).toContainText(/Choose tiles|left|shut the box/);
    if (!(await game.locator('button.b-tile').count())) break;
    const { tiles } = await answer(game);
    for (const n of tiles) await game.getByRole('button', { name: `Tile ${n}` }).click();
    await game.getByRole('button', { name: `Shut ${tiles.join(' + ')}` }).click();
    await expect(game.getByLabel(`Tile ${tiles[0]}, shut`)).toBeVisible();
  }
  await expect(status).toContainText('Choose tiles', { timeout: 20_000 });
  await expect(game.locator('.b-shut')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('rolls by hand and shuts by keyboard', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(status).toContainText('Choose tiles');
  await game.getByRole('switch', { name: 'Auto-roll' }).click();
  const { tiles } = await answer(game);
  await game.locator('button.b-tile').first().focus();
  for (const n of tiles) await page.keyboard.press(String(n));
  await game.getByRole('button', { name: /^Shut \d/ }).click();
  await expect(game.getByRole('button', { name: 'Roll' })).toBeVisible();
  await page.keyboard.press('r');
  await expect(status).toContainText(/Choose tiles|left|Waiting/);
  expect(errors).toEqual([]);
});
