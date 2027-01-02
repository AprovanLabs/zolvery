import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { choose, startGame } from './people';

const HOLD = '.z-course-track [data-tone="hold"]';

async function open(page: Page, players: string, shared = false) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/aeroplane-chess');
  await choose(page, 'Players', players);
  if (shared) await choose(page, players === '2' ? 'Opponent' : 'Opponents', 'person');
  await choose(page, 'Planes each', '2');
  await startGame(page);
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

/** Where everything stands. */
const stands = (game: FrameLocator) =>
  game
    .locator('.z-course-track [data-cell]')
    .evaluateAll((cells) =>
      cells
        .map((c) =>
          c
            .getAttribute('aria-label')
            ?.replace(
              /, (can move|move here|capture here|stack here|finish here|recruit here).*/,
              '',
            ),
        )
        .join('|'),
    );

async function play(game: FrameLocator, press: (l: Locator) => Promise<void>) {
  await expect(game.locator(HOLD).first()).toBeVisible({ timeout: 20_000 });
  const before = await stands(game);
  await press(game.locator(HOLD).first());
  await expect.poll(() => stands(game)).not.toBe(before);
}

const step = (page: Page) =>
  page.frames()[1].evaluate((hold) => document.querySelector<HTMLElement>(hold)?.click(), HOLD);

test('plays Airplane Race against computer players @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page, '3');
  await expect(game.locator('.z-seat')).toHaveCount(3);
  await expect(game.locator(HOLD).first()).toBeVisible({ timeout: 20_000 });
  await expect(game.getByRole('img', { name: /Die showing/ })).toHaveCount(1);
  await expect(status).toBeInViewport();
  await expect(game.locator('.z-course-base')).toHaveCount(3);
  await play(game, (l) => (isMobile ? l.tap() : l.click()));
  await expect(game.locator(HOLD).first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('rolls by hand when automatic rolling is off', async ({ page }) => {
  const { game, errors, status } = await open(page, '2', true);
  await expect(game.locator(HOLD).first()).toBeVisible();
  await game.getByRole('switch', { name: 'Auto-roll' }).click();
  const roll = game.getByRole('button', { name: 'Roll', exact: true });
  for (let i = 0; i < 60 && !(await roll.isVisible()); i++) {
    await step(page);
    await page.waitForTimeout(100);
  }
  await expect(status).toContainText(/Roll|Throw/);
  await expect(game.locator(HOLD)).toHaveCount(0);
  for (let i = 0; i < 40 && !(await game.locator(HOLD).count()); i++) {
    if (await roll.isVisible()) await roll.click();
    await page.waitForTimeout(100);
  }
  await expect(game.locator(HOLD).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishes a game of Airplane Race', async ({ page }) => {
  test.setTimeout(90_000);
  const { errors, status } = await open(page, '2', true);
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 1500 && !(await again.isVisible()); i++) {
    await step(page);
    await page.waitForTimeout(30);
  }
  await expect(status).toHaveText('All 2 planes are home.');
  await again.click();
  await expect(again).toBeHidden();
  expect(errors).toEqual([]);
});

test('finds Airplane Race by its new and old names @phone', async ({ page }) => {
  const row = page.locator('.rows a[href="/play/aeroplane-chess"]').first();
  for (const q of ['Airplane Race', 'Aeroplane Chess']) {
    await page.goto(`/?q=${encodeURIComponent(q)}`);
    await expect(row).toContainText('Airplane Race');
  }
  await row.click();
  await expect(page).toHaveTitle(/Airplane Race/);
  await expect(page.locator('.entry-head')).toContainText('Airplane Race');
});
