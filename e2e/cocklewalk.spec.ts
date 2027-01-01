import { expect, type Page, test } from '@playwright/test';
import { signIn, unique } from './people';
import { openSheet } from './sheet';

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const s = await openSheet(page, 'cocklewalk', 'Sandbar', mode);
  const steps = s.game.getByRole('button', { name: /step here/ });
  const crab = s.game.locator('[aria-label*="your crab"]');
  const finish = s.game.getByRole('button', { name: /^Finish/ });
  const left = s.labels.map((l) => Number(/(\d+) steps? left/.exec(l)![1]));
  // The highest sand, so the walk has somewhere to go.
  const high = left.indexOf(Math.max(...left));
  const next = async () => Number(await steps.first().getAttribute('data-cell'));
  const end = async () => {
    await finish.click();
    await expect(page.getByText(/Gathered \d+ shells? for \d+ points?/)).toBeVisible();
  };
  return { ...s, steps, crab, finish, left, high, next, end };
}

test('gathers shells in Cocklewalk @phone', async ({ page }) => {
  const g = await open(page);
  await expect(g.finish).toBeDisabled();
  await expect(g.game.locator('.cw-soon')).toHaveCount(6);
  await g.cells.nth(g.high).click();
  await expect(g.cells.nth(g.high)).toHaveAccessibleName(/your crab/);
  const to = await g.next();
  await g.drag(g.high, to);
  await expect(g.cells.nth(to)).toHaveAccessibleName(/your crab/);
  await g.button('Undo').click();
  await expect(g.cells.nth(g.high)).toHaveAccessibleName(/your crab/);

  // Sand out of reach tells how long it lasts.
  const far = g.left.findIndex((_, i) => Math.abs(Math.floor(i / 6) - Math.floor(g.high / 6)) > 2);
  await g.cells.nth(far).click();
  await expect(g.status).toContainText(`floods in ${g.left[far]} steps`);
  await expect(g.cells.nth(g.high)).toHaveAccessibleName(/your crab/);

  for (let k = 0; k < 3; k++) await g.steps.first().click();
  await expect(g.game.locator('.cw-wet')).toHaveCount(6);
  await g.button('Start over').click();
  await expect(g.crab).toHaveCount(0);

  await g.cells.nth(g.high).click();
  for (let k = 0; k < 18 && (await g.steps.count()); k++) await g.steps.last().click();
  await expect(g.status).toContainText('Cut off by the tide');
  await g.end();
  await g.button('Best walk').click();
  await expect(g.game.getByText('Best walk', { exact: true })).toHaveCount(2);
  expect(g.errors).toEqual([]);
});

test('walks Cocklewalk by keyboard', async ({ page }) => {
  const g = await open(page);
  await g.cells.nth(g.high).focus();
  await page.keyboard.press('Enter');
  await expect(g.cells.nth(g.high)).toHaveAccessibleName(/your crab/);
  const to = await g.next();
  const keys: Record<number, string> = {
    1: 'ArrowRight',
    [-1]: 'ArrowLeft',
    6: 'ArrowDown',
    [-6]: 'ArrowUp',
  };
  await page.keyboard.press(keys[to - g.high]);
  await expect(g.cells.nth(to)).toHaveAccessibleName(/your crab/);
  await page.keyboard.press('Backspace');
  await expect(g.cells.nth(g.high)).toHaveAccessibleName(/your crab/);
  await page.keyboard.press('Backspace');
  await expect(g.finish).toBeDisabled();
  expect(g.errors).toEqual([]);
});

test('ranks a daily Cocklewalk', async ({ page }) => {
  await signIn(page.request, unique('cockle'));
  const g = await open(page, 'daily');
  await g.cells.nth(g.high).click();
  await g.end();
  await expect(page.getByRole('link', { name: /#\d+ of \d+.*Today's shells/ })).toBeVisible();
});
