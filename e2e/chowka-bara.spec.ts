import { expect, type FrameLocator, type Locator, type Page, test } from '@playwright/test';
import { choose, seatTwo, startGame } from './people';

const HOLD = '.z-course-track [data-tone="hold"]';

async function open(page: Page, players: string, shared = false) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/chowka-bara');
  await choose(page, 'Players', players);
  if (shared) await choose(page, players === '2' ? 'Opponent' : 'Opponents', 'person');
  await choose(page, 'Pieces each', '2');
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

test('plays Chowka Bara against computer players @phone', async ({ page, isMobile }) => {
  const { game, errors, status } = await open(page, '4');
  await expect(game.locator('.z-seat')).toHaveCount(4);
  await expect(game.locator(HOLD).first()).toBeVisible({ timeout: 20_000 });
  await expect(game.getByRole('img', { name: /Shell showing/ })).toHaveCount(4);
  await expect(status).toBeInViewport();
  await expect(game.getByRole('button', { name: /inner ring, shut/ }).first()).toBeVisible();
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

test('moves by keyboard', async ({ page }) => {
  const { game, errors } = await open(page, '2', true);
  await expect(game.locator(HOLD).first()).toBeVisible();
  await game.locator('[data-cell="12"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(game.locator(HOLD).first()).toBeFocused();
  const before = await stands(game);
  await page.keyboard.press('Enter');
  await expect.poll(() => stands(game)).not.toBe(before);
  expect(errors).toEqual([]);
});

test('finishes a game of Chowka Bara', async ({ page }) => {
  test.setTimeout(90_000);
  const { errors, status } = await open(page, '2', true);
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 1500 && !(await again.isVisible()); i++) {
    await step(page);
    await page.waitForTimeout(30);
  }
  await expect(status).toHaveText('All 2 pieces are home.');
  await again.click();
  await expect(again).toBeHidden();
  expect(errors).toEqual([]);
});

test('plays Chowka Bara at an online table', async ({ page, browser, baseURL }) => {
  const { host, away, close } = await seatTwo(page, browser, baseURL!, 'chowka-bara', false, true);
  await expect
    .poll(async () => (await host.locator(HOLD).count()) + (await away.locator(HOLD).count()))
    .toBeGreaterThan(0);
  const [mine, theirs] = (await host.locator(HOLD).count()) ? [host, away] : [away, host];
  await expect(theirs.locator(HOLD)).toHaveCount(0);
  const before = await stands(theirs);
  await play(mine, (l) => l.click());
  await expect.poll(() => stands(theirs)).not.toBe(before);
  await close();
});
