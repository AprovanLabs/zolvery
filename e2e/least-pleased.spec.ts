import { expect, type FrameLocator, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/least-pleased?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const cast = game.locator('.lp-cast > *');
  await expect(cast).toHaveCount(3);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  return {
    game,
    cast,
    errors,
    free: game.locator('[data-open]:not([data-own])'),
    finish: game.getByRole('button', { name: /^Finish/ }),
    status: game.getByRole('status'),
  };
}

async function shareAll(game: FrameLocator) {
  const cast = game.locator('.lp-cast > *');
  const free = game.locator('[data-open]:not([data-own])');
  const unclaimed = game.locator('[data-parcel]:not([data-own])');
  for (let k = 0; (await unclaimed.count()) > 0 && k < 40; k++) {
    await cast.nth(k % 3).click();
    if (await free.count()) await free.first().click();
  }
  await expect(unclaimed).toHaveCount(0);
}

test('shares the island in Least Pleased @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.finish).toBeDisabled();
  const name = (await g.cast.first().getAttribute('aria-label'))!.split(',')[0];
  const tastes = g.game.getByRole('list', { name: `What the ${name.toLowerCase()} likes` });
  await expect(tastes).toBeVisible();

  await g.game.locator('[data-parcel]:not([data-own]):not([data-open])').first().click();
  await expect(g.status).toContainText('one piece');

  const at = await g.free.first().getAttribute('data-parcel');
  const parcel = g.game.locator(`[data-parcel="${at}"]`);
  await parcel.click();
  await expect(parcel).toHaveAccessibleName(new RegExp(`${name}'s`));
  await g.game.getByRole('button', { name: 'Undo' }).click();
  await expect(parcel).not.toHaveAttribute('data-own');
  await parcel.click();
  await parcel.click();
  await expect(parcel).not.toHaveAttribute('data-own');

  await g.game.locator('[data-home][data-own="1"]').click();
  await expect(g.cast.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(tastes).toHaveCount(0);

  await shareAll(g.game);
  await expect(g.status).toContainText('All shared');
  await g.finish.click();
  await expect(page.getByText(/Scored \d+ of|A perfect split/)).toBeVisible();
  await g.game.getByRole('button', { name: 'Best split' }).click();
  await expect(g.game.getByText('Best score')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Least Pleased by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.game.locator('[data-parcel][tabindex="0"]').focus();
  await page.keyboard.press('2');
  await expect(g.cast.nth(1)).toHaveAttribute('aria-pressed', 'true');
  const before = await g.game.locator('[data-parcel][tabindex="0"]').getAttribute('data-parcel');
  for (const k of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
    await page.keyboard.press(k);
    if ((await g.game.locator(':focus').getAttribute('data-parcel')) !== before) break;
  }
  await expect(g.game.locator(':focus')).not.toHaveAttribute('data-parcel', before!);
  await g.free.first().focus();
  await page.keyboard.press('Enter');
  await expect(g.game.locator(':focus')).toHaveAttribute('data-own', '1');
  await page.keyboard.press('u');
  await expect(g.game.locator(':focus')).not.toHaveAttribute('data-own');
  expect(g.errors).toEqual([]);
});

test('ranks a daily Least Pleased', async ({ page }) => {
  await signIn(page.request, unique('pleased'));
  const g = await open(page, 'daily');
  await shareAll(g.game);
  await g.finish.click();
  await expect(page.getByText(/Scored \d+ of|A perfect split/)).toBeVisible();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's island/ })).toBeVisible();
});
