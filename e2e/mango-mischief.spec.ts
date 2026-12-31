import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/mango-mischief?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const reach = game.getByRole('button', { name: /in reach/ });
  await expect(reach).toHaveCount(4);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const take = game.getByRole('button', { name: /^Take \d+$/ });
  const keep = game.getByRole('button', { name: /^Keep \d+$/ });
  const mine = game.locator('.m-mine');
  const pick = async () => {
    const n = await mine.count();
    await reach.first().click();
    await take.click();
    await expect(mine).toHaveCount(n + 1);
  };
  const finish = async () => {
    while (!(await keep.isVisible())) await pick();
    await keep.click();
    await expect(page.getByText(/the monkey \d+–\d+/)).toBeVisible();
  };
  return { game, reach, take, keep, mine, pick, finish, errors, status: game.getByRole('status') };
}

test('outpicks the monkey in Mango Mischief @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.status).toContainText('front mango');
  await g.reach.first().click();
  await expect(g.status).toContainText(/You get \d+\. The monkey snatches \d+/);
  await expect(g.game.locator('.m-prey')).toHaveCount(1);
  await g.reach.first().click();
  await expect(g.mine).toHaveCount(1);
  await g.game.getByRole('button', { name: 'Undo' }).click();
  await expect(g.mine).toHaveCount(0);
  await g.finish();
  await g.game.getByRole('button', { name: 'Best picks' }).click();
  await expect(g.game.getByText('Best haul', { exact: true })).toBeVisible();
  expect(g.errors).toEqual([]);
});

test('plays Mango Mischief by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.reach.first().focus();
  await page.keyboard.press('2');
  await expect(g.take).toBeVisible();
  await page.keyboard.press('2');
  await expect(g.mine).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect(g.mine).toHaveCount(0);
  expect(g.errors).toEqual([]);
});

test('ranks a daily Mango Mischief', async ({ page }) => {
  await signIn(page.request, unique('mm'));
  const g = await open(page, 'daily');
  await g.finish();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's haul/ })).toBeVisible();
});
