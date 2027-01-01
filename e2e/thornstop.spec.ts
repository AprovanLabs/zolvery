import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/thornstop?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const grass = game.getByRole('button', { name: /pave here/ });
  await expect(grass.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const stones = game.locator('[aria-label*="paving stone"]');
  const thorns = game.locator('.ts-thorn');
  const finish = game.getByRole('button', { name: /^Finish/ });
  const playOut = async () => {
    for (let n = await stones.count(); await grass.count(); n++) {
      await grass.last().click();
      await expect(stones).toHaveCount(n + 1);
    }
    await expect(finish).toHaveText(/Finish with \d+/);
    await finish.click();
    await expect(page.getByText(/Saved \d of 8 flower beds for \d+ points?/)).toBeVisible();
  };
  return { game, grass, stones, thorns, finish, playOut, errors, status: game.getByRole('status') };
}

test('holds back the brambles in Thornstop @phone', async ({ page }) => {
  const t = await open(page);
  const undo = t.game.getByRole('button', { name: 'Undo' });
  await expect(t.finish).toBeDisabled();
  await expect(undo).toBeDisabled();
  await expect(t.thorns).toHaveCount(1);
  await expect(t.game.getByRole('button', { name: /brambles next turn/ }).first()).toBeVisible();

  await t.game
    .getByRole('button', { name: /bramble seed/ })
    .first()
    .click();
  await expect(t.status).toContainText('bramble seed');
  await t.game.getByRole('button', { name: /pond/ }).first().click();
  await expect(t.status).toContainText('Ponds already stop brambles');

  await t.grass.last().click();
  await expect(t.stones).toHaveCount(1);
  expect(await t.thorns.count()).toBeGreaterThan(1);
  await undo.click();
  await expect(t.thorns).toHaveCount(1);

  await t.grass.last().click();
  await t.stones.first().click();
  await expect(t.stones).toHaveCount(0);

  await t.grass.last().click();
  await t.game.getByRole('button', { name: 'Start over' }).click();
  await expect(t.stones).toHaveCount(0);

  await t.playOut();
  await t.game.getByRole('button', { name: 'Strong defense' }).click();
  await expect(t.status).toContainText('Numbers show the order');
  await expect(t.stones.first()).toHaveText(/\d+/);
  expect(t.errors).toEqual([]);
});

test('plays Thornstop by keyboard', async ({ page }) => {
  const t = await open(page);
  await t.grass.first().focus();
  await page.keyboard.press('Enter');
  await expect(t.stones).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect(t.stones).toHaveCount(0);
  expect(t.errors).toEqual([]);
});

test('ranks a daily Thornstop', async ({ page }) => {
  await signIn(page.request, unique('thorn'));
  const t = await open(page, 'daily');
  await t.playOut();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's score/ })).toBeVisible();
});
