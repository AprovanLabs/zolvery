import { expect, type Page, test } from '@playwright/test';

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/play/royal-game-of-ur?mode=local');
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return { game, errors, status: game.getByRole('status') };
}

test('moves pieces in the Royal Game of Ur @phone', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await expect(game.getByRole('img', { name: /Die showing/ })).toHaveCount(4);
  const dice = game.getByRole('group', { name: /Dice, total/ });
  const movable = game.locator('[data-tone="hold"]');
  await expect(movable.first()).toBeVisible({ timeout: 10_000 });

  const roll = Number((await dice.getAttribute('aria-label'))!.slice(-1));
  await game.getByRole('button', { name: 'Your pieces waiting: 7, enter one' }).click();
  await expect(game.getByRole('button', { name: /Your pieces waiting: 6/ })).toBeVisible();
  await expect(
    game.getByRole('button', { name: new RegExp(`Your square ${roll},.*Your piece`) }),
  ).toBeVisible();

  // Pressing the marked square moves the piece too.
  await expect(movable.first()).toBeVisible({ timeout: 10_000 });
  const before = await game.locator('.u-board').innerHTML();
  await game.locator('[data-mark]').first().click();
  await expect.poll(() => game.locator('.u-board').innerHTML()).not.toBe(before);
  await expect(status).not.toBeEmpty();
  expect(errors).toEqual([]);
});

test('plays the Royal Game of Ur by keyboard between two people', async ({ page }) => {
  const { game, errors, status } = await open(page);
  await page.getByLabel('Opponent').selectOption('person');
  await expect(status).toContainText(/Player [12]'s turn/);
  const who = (await status.textContent())!.match(/Player [12]'s turn/)![0].slice(0, 8);
  const start = game.getByRole('button', { name: `${who}'s pieces waiting: 7, enter one` });
  await start.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(start).not.toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(start).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    game.getByRole('button', { name: new RegExp(`${who}'s pieces waiting: 6`) }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('finishes a game of the Royal Game of Ur', async ({ page }) => {
  test.setTimeout(120_000);
  const { game, errors, status } = await open(page);
  await page.getByLabel('Opponent').selectOption('person');
  await expect(status).toContainText(/Player [12]'s turn/);
  const frame = page.frames()[1];
  const again = page.getByRole('button', { name: 'Play again' });
  for (let i = 0; i < 600 && !(await again.isVisible()); i++) {
    await frame.evaluate(() => {
      const open = [...document.querySelectorAll<HTMLElement>('[data-tone="hold"]')];
      // Prefer the piece furthest along.
      const far = (el: HTMLElement) => {
        const l = el.getAttribute('aria-label') ?? '';
        const n = Number(l.match(/square (\d+)/)?.[1] ?? 0);
        return l.startsWith('Middle') ? n + 4 : n;
      };
      open.sort((a, b) => far(b) - far(a))[0]?.click();
    });
    await page.waitForTimeout(30);
  }
  await expect(page.getByText(/Player [12] won/)).toBeVisible();
  await again.click();
  await expect(game.getByRole('button', { name: /waiting: 7/ })).toHaveCount(2);
  expect(errors).toEqual([]);
});
