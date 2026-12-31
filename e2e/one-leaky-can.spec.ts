import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';
import { drag } from './sheet';

async function open(page: Page, mode = 'local') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/play/one-leaky-can?mode=${mode}`);
  await expect(page.locator('.game-frame[data-ready]')).toBeVisible();
  const game = page.frameLocator('iframe');
  const steps = game.getByRole('button', { name: /step here/ });
  await expect(steps.first()).toBeVisible();
  const overflow = await game.locator('html').evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const can = game.locator('[aria-label*="your can"]');
  const at = async () => Number(await can.getAttribute('data-cell'));
  const finish = game.getByRole('button', { name: /^Finish/ });
  const end = async () => {
    await finish.click();
    await expect(page.getByText(/Grew \d+ flowers? for \d+ points?/)).toBeVisible();
  };
  return { game, steps, at, finish, end, errors, status: game.getByRole('status') };
}

test('waters the garden in One Leaky Can @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.finish).toBeDisabled();
  const cell = (i: number) => g.game.locator(`[data-cell="${i}"]`);
  const home = await g.at();
  const to = Number(await g.steps.first().getAttribute('data-cell'));
  await drag(page, [cell(home), cell(to)]);
  await expect(cell(to)).toHaveAccessibleName(/your can/);
  await expect(cell(home)).not.toHaveAccessibleName(/step here/);
  await g.game.getByRole('button', { name: 'Undo' }).click();
  await expect(cell(home)).toHaveAccessibleName(/your can/);
  while (await g.steps.count()) await g.steps.last().click();
  await expect(g.status).toContainText('The can is empty');
  await g.end();
  await g.game.getByRole('button', { name: 'Best walk' }).click();
  await expect(g.game.getByText('Best walk', { exact: true })).toHaveCount(2);
  expect(g.errors).toEqual([]);
});

test('walks One Leaky Can by keyboard', async ({ page }) => {
  const g = await open(page);
  const home = await g.at();
  const to = Number(await g.steps.first().getAttribute('data-cell'));
  const keys: Record<number, [string, string]> = {
    1: ['ArrowRight', 'ArrowLeft'],
    [-1]: ['ArrowLeft', 'ArrowRight'],
    5: ['ArrowDown', 'ArrowUp'],
    [-5]: ['ArrowUp', 'ArrowDown'],
  };
  const [go, back] = keys[to - home];
  await g.steps.first().focus();
  await page.keyboard.press(go);
  await expect(g.finish).toBeEnabled();
  expect(await g.at()).toBe(to);
  await page.keyboard.press(back);
  await expect(g.status).toContainText('No stepping straight back');
  await page.keyboard.press('Backspace');
  await expect(g.finish).toBeDisabled();
  expect(g.errors).toEqual([]);
});

test('ranks a daily One Leaky Can', async ({ page }) => {
  await signIn(page.request, unique('can'));
  const g = await open(page, 'daily');
  await g.steps.first().click();
  await g.end();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's garden/ })).toBeVisible();
});
