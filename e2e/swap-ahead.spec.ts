import { expect, type Page, test } from '@playwright/test';
import { reconfigure, seatTwo } from './people';

const movable = '[data-tone="hold"]';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/swap-ahead?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors };
}

test('moves pieces along the path in Swap Ahead @phone', async ({ page }) => {
  const { game, errors } = await open(page);
  await expect(game.getByRole('img', { name: /Stick showing/ })).toHaveCount(4);
  const by = (await game.getByRole('img', { name: 'Stick showing 1' }).count()) || 5;
  await expect(game.getByRole('group', { name: `Sticks, total ${by}` })).toBeVisible();
  await expect(game.getByRole('button', { name: 'Square 15, water' })).toBeVisible();
  // The front piece always has room.
  await game.getByRole('button', { name: `Square 8, Your piece, can move ${by}` }).click();
  await expect(game.locator('[data-last]')).toBeVisible();

  // Pressing the marked square moves the piece too.
  await expect(game.locator(movable).first()).toBeVisible({ timeout: 10_000 });
  const board = game.getByRole('group', { name: 'Path' });
  const before = await board.innerHTML();
  await game.locator('[data-mark]').first().click();
  await expect.poll(() => board.innerHTML()).not.toBe(before);
  expect(errors).toEqual([]);
});

test('swaps by keyboard and rolls by hand in Swap Ahead', async ({ page }) => {
  const { game, errors } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  const front = game.getByRole('button', { name: /^Square 8, Player 1's piece/ });
  await front.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(front).not.toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(front).toBeFocused();

  await game.getByRole('switch', { name: 'Auto-roll' }).click();
  const swap = game.locator('[data-mark="ring"]');
  if (await swap.count()) {
    await swap.first().focus();
    await page.keyboard.press('Enter');
    await expect(game.getByRole('status')).toContainText('Another throw');
  } else {
    await front.focus();
    await page.keyboard.press('Enter');
    await expect(game.getByRole('button', { name: /^Square 8$/ })).toBeVisible();
  }
  await game.getByRole('button', { name: 'Roll' }).click();
  await expect(game.locator(movable).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishes a game of Swap Ahead', async ({ page }) => {
  test.setTimeout(90_000);
  const { game, errors } = await open(page);
  await reconfigure(page, 'Opponent', 'person');
  await expect(game.locator(movable).first()).toBeVisible();
  const frame = page.frames()[1];
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 400 && !(await again.isVisible()); i++) {
    await frame.evaluate(() => {
      const pick =
        document.querySelector<HTMLElement>('.sa-finish[data-mark]') ??
        document.querySelector<HTMLElement>('[data-tone="hold"]');
      pick?.click();
    });
    await page.waitForTimeout(30);
  }
  await expect(game.getByRole('status')).toContainText('3 pieces home');
  await again.click();
  await expect(game.getByRole('button', { name: /^Square 1, Player 1's piece/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('plays Swap Ahead at an online table', async ({ page, browser, baseURL }) => {
  const { ada, host, away, close } = await seatTwo(page, browser, baseURL!, 'swap-ahead');
  await expect
    .poll(async () => (await host.locator(movable).count()) + (await away.locator(movable).count()))
    .toBeGreaterThan(0);
  const [now, next] = (await host.locator(movable).count()) ? [host, away] : [away, host];
  await expect(away.getByRole('button', { name: new RegExp(`${ada}'s piece`) })).toHaveCount(4);
  await now.getByRole('button', { name: /^Square 8, Your piece/ }).click();
  await expect(next.getByRole('button', { name: /^Square 8(, move here)?$/ })).toBeVisible();
  const pieces = now.locator('.sa-board [data-cell]');
  const labels = () => pieces.evaluateAll((all) => all.map((c) => c.ariaLabel).join());
  const before = await labels();
  await next.locator(movable).first().click();
  await expect.poll(labels).not.toBe(before);
  await close();
});
