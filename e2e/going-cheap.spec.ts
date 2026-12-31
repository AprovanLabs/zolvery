import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/going-cheap?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const rung = (p: number) => game.getByRole('button', { name: new RegExp(`^Buy at ${p} `) });
  await expect(rung(10)).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const status = game.getByRole('status');
  const finish = async (from = 0) => {
    for (let i = from; i < 6; i++) {
      await rung(10).click();
      await game.getByRole('button', { name: 'Buy for 10' }).click();
      if (i < 5) {
        await expect(status).toContainText('would have paid');
        await game.getByRole('button', { name: 'Next lot' }).click();
        await expect(game.getByText(`${i + 2}/6`)).toBeVisible();
      }
    }
    await expect(page.getByText(/Made \d+ profit/)).toBeVisible();
  };
  return { game, rung, status, finish, errors };
}

test('haggles through Going Cheap @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.game.getByRole('button', { name: 'Buy', exact: true })).toBeDisabled();
  await g.rung(10).click();
  await expect(g.status).toContainText('Safe');
  await g.finish();
  await expect(g.game.getByText('6/6')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Going Cheap by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.rung(10).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(g.rung(9)).toHaveAttribute('aria-pressed', 'true');
  await expect(g.rung(9)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(g.game.getByRole('button', { name: 'Next lot' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(g.game.getByText('2/6')).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Going Cheap', async ({ page }) => {
  await signIn(page.request, unique('gc'));
  const g = await open(page, 'daily');
  await g.finish();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's profit/ })).toBeVisible();
});
