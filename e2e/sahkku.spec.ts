import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { choose, startGame } from './people';

const HOLD = '.z-course-track [data-tone="hold"]';
const LIVE = '.z-course-track [data-tone="hold"], .z-course-track [data-selected]';

async function open(page: Page, shared = false) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/sahkku');
  if (shared) await choose(page, 'Opponent', 'person');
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

/** Makes one move, choosing where to go when asked. */
async function play(game: FrameLocator, press: (l: Locator) => Promise<void>) {
  const held = game.locator('.z-course-track [data-selected]');
  await expect(game.locator(LIVE).first()).toBeVisible({ timeout: 20_000 });
  const before = await stands(game);
  if (!(await held.count())) await press(game.locator(HOLD).first());
  await expect
    .poll(async () => (await held.count()) > 0 || (await stands(game)) !== before)
    .toBe(true);
  if (await held.count()) await press(game.locator('.z-course-track [data-mark]').first());
  await expect.poll(() => stands(game)).not.toBe(before);
}

const step = (page: Page) =>
  page.frames()[1].evaluate(() => {
    const find = (s: string) => document.querySelector<HTMLElement>(`.z-course-track ${s}`);
    (find('[data-selected]') ? find('[data-mark]') : find('[data-tone="hold"]'))?.click();
  });

test('plays Sáhkku against computer players @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page);
  await expect(game.locator('.z-seat')).toHaveCount(2);
  await expect(game.locator(LIVE).first()).toBeVisible({ timeout: 20_000 });
  await expect(game.getByRole('img', { name: /Die showing/ })).toHaveCount(2);
  await expect(status).toBeInViewport();
  await play(game, (l) => (isMobile ? l.tap() : l.click()));
  await expect(game.locator(LIVE).first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('rolls by hand when automatic rolling is off', async ({ page }) => {
  const { game, errors, status } = await open(page, true);
  await expect(game.locator(LIVE).first()).toBeVisible();
  await game.getByRole('switch', { name: 'Auto-roll' }).click();
  const roll = game.getByRole('button', { name: 'Roll', exact: true });
  for (let i = 0; i < 60 && !(await roll.isVisible()); i++) {
    await step(page);
    await page.waitForTimeout(100);
  }
  await expect(status).toContainText(/Roll|Throw/);
  await expect(game.locator(LIVE)).toHaveCount(0);
  for (let i = 0; i < 40 && !(await game.locator(LIVE).count()); i++) {
    if (await roll.isVisible()) await roll.click();
    await page.waitForTimeout(100);
  }
  await expect(game.locator(LIVE).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('throws an X again', async ({ page }) => {
  const { game, errors } = await open(page, true);
  const rethrow = game.getByRole('button', { name: 'Throw X again' });
  await expect(rethrow).toBeEnabled();
  await expect(game.getByRole('button', { name: /neutral king/ })).toBeVisible();
  await rethrow.click();
  await expect(game.locator(LIVE).first()).toBeVisible();
  await expect(game.locator('[aria-label*="asleep"]')).toHaveCount(16);
  expect(errors).toEqual([]);
});

test('finishes a game of Sáhkku', async ({ page }) => {
  test.setTimeout(90_000);
  const { errors, status } = await open(page, true);
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 1500 && !(await again.isVisible()); i++) {
    await step(page);
    await page.waitForTimeout(30);
  }
  await expect(status).toHaveText('The last soldier of one army has fallen.');
  await again.click();
  await expect(again).toBeHidden();
  expect(errors).toEqual([]);
});
