import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/regift-parade?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const guests = game.locator('.r-guest');
  await expect(guests.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const left = game.locator('.r-queue li:not(.r-empty)');
  const give = game.getByRole('button', { name: /^Give to/ });
  const hand = async (i: number) => {
    const n = await left.count();
    await guests.nth(i).click();
    await give.click();
    await expect(left).toHaveCount(n - 1);
  };
  const finish = async () => {
    while (await left.count()) await hand(0);
    await game.getByRole('button', { name: /^Finish with \d+$/ }).click();
    await expect(page.getByText(/\d+ cheer [♥♡·]/)).toBeVisible();
  };
  return { game, guests, left, give, hand, finish, errors, status: game.getByRole('status') };
}

test('hands out presents in Regift Parade @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.status).toContainText('Pick a guest');
  await g.hand(0);
  await g.guests.nth(0).click();
  await expect(g.status).toContainText('cheer');
  await expect(g.guests.nth(1)).toHaveAccessibleName(/Holds/);
  await g.guests.nth(0).click();
  await expect(g.give).toHaveCount(0);
  await g.game.getByRole('button', { name: 'Undo' }).click();
  await expect(g.status).toContainText('Pick a guest');
  await g.finish();
  await g.game.getByRole('button', { name: 'Best party' }).click();
  await expect(g.game.getByText('Best cheer', { exact: true })).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Regift Parade by keyboard', async ({ page }) => {
  const g = await open(page);
  const n = await g.left.count();
  await g.guests.first().focus();
  await page.keyboard.press('2');
  await expect(g.give).toBeVisible();
  await page.keyboard.press('2');
  await expect(g.left).toHaveCount(n - 1);
  await page.keyboard.press('Backspace');
  await expect(g.left).toHaveCount(n);
  expect(g.errors).toEqual([]);
});

test('ranks a daily Regift Parade', async ({ page }) => {
  await signIn(page.request, unique('regift'));
  const g = await open(page, 'daily');
  await g.finish();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's cheer/ })).toBeVisible();
});
