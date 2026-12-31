import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/midnight-laps?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const could = game.locator('.l-could');
  await expect(could.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const status = game.getByRole('status');
  const here = game.locator('.l-here');
  const look = async (spot = could.first()) => {
    const before = await game.locator('.laps').innerText();
    await spot.click();
    await expect.poll(() => game.locator('.laps').innerText()).not.toBe(before);
  };
  const finish = async () => {
    for (let r = 0; r < 3; r++) {
      await expect(could.first()).toBeVisible();
      while (!(await here.count())) await look();
      if (r < 2) await game.getByRole('button', { name: 'Next round' }).click();
    }
    await expect(page.getByText(/Caught \d of 3 for \d+ points?/)).toBeVisible();
  };
  return { game, could, here, look, finish, errors, status };
}

test('follows the tracks in Midnight Laps @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.status).toContainText('left these tracks');
  const all = await g.could.count();
  await g.game.locator('.l-cast button:enabled').first().click();
  await expect(g.status).toContainText("If it's the");
  expect(await g.could.count()).toBeLessThanOrEqual(all);
  await g.look(g.game.locator('button.l-bare').first());
  await expect(g.status).toContainText(/Missed|No tracks/);
  await g.finish();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Midnight Laps', async ({ page }) => {
  await signIn(page.request, unique('laps'));
  const g = await open(page, 'daily');
  await g.finish();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Tonight's catch/ })).toBeVisible();
});
