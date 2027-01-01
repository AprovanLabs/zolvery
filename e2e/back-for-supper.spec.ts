import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/back-for-supper?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const flags = game.getByRole('button', { name: /^Flag worth/ });
  await expect(flags).toHaveCount(8);
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const reachable = game.locator('.s-flag[data-state="open"]');
  const visited = game.locator('.s-flag[data-state="been"]');
  const home = game.getByRole('button', { name: /^Go home/ });
  const end = async () => {
    await home.click();
    await expect(page.getByText(/\d+ points? (from \d+ flags?|, a perfect walk)/)).toBeVisible();
  };
  return {
    game,
    flags,
    reachable,
    visited,
    home,
    end,
    errors,
    status: game.getByRole('status'),
  };
}

test('walks out and back in Back for Supper @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.home).toBeDisabled();
  await expect(g.reachable).toHaveCount(8);
  const first = g.flags.first();
  await first.click();
  await expect(first).toHaveAccessibleName(/stop 1, you are here/);
  await g.game.getByRole('button', { name: 'Undo' }).click();
  await expect(g.visited).toHaveCount(0);

  await first.click();
  await expect(g.visited).toHaveCount(1);
  if (await g.reachable.count()) {
    await g.reachable.first().click();
    await expect(g.visited).toHaveCount(2);
    // Tapping an earlier stop goes back to it.
    await first.click();
    await expect(g.visited).toHaveCount(1);
  }

  for (let n = 1; await g.reachable.count(); n++) {
    await g.reachable.first().click();
    await expect(g.visited).toHaveCount(n + 1);
  }
  await expect(g.status).toContainText('Time to head home');
  const far = g.game.locator('.s-flag[data-state="far"]');
  if (await far.count()) {
    await far.first().click({ force: true });
    await expect(g.game.getByText(/Too far/)).toBeVisible();
  }
  // One flag is never the best walk.
  await first.click();
  await expect(g.visited).toHaveCount(1);
  await g.end();

  await g.game.getByRole('button', { name: 'Best walk' }).click();
  await expect(g.game.getByText('Best walk', { exact: true })).toHaveCount(2);
  expect(await g.visited.count()).toBeGreaterThanOrEqual(4);
  expect(g.errors).toEqual([]);
});

test('plays Back for Supper by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.flags.first().focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(g.status).toContainText('to spare');
  await page.keyboard.press('Enter');
  await expect(g.visited).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect(g.visited).toHaveCount(0);
  expect(g.errors).toEqual([]);
});

test('ranks a daily Back for Supper', async ({ page }) => {
  await signIn(page.request, unique('supper'));
  const g = await open(page, 'daily');
  await g.reachable.first().click();
  await g.end();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's walk/ })).toBeVisible();
});
