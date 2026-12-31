import { expect, type Page, test } from '@playwright/test';
import { search, span } from '../games/sumstrip/strips';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'sumstrip', 'Number grid', mode);
  const size = Math.sqrt(o.labels.length);
  const nums = o.labels.map((l) => Number(l.split(', ')[2]));
  const totals = async (side: string) =>
    (
      await o.game
        .locator(`[data-side="${side}"] .z-clue`)
        .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!))
    ).map((l) => Number(l.match(/totals (\d+)/)![1]));
  const rows = await totals('right');
  const cols = await totals('top');
  const way = search({ size, nums, rows, cols }).list[0];
  const strips = rows.map((_, r) => {
    const { from, to } = span(size, way[r * size]);
    return [r * size + from, r * size + to] as const;
  });
  const tap = async ([a, b]: readonly [number, number]) => {
    await o.cells.nth(a).click();
    await o.cells.nth(b).click();
  };
  return { ...o, size, nums, rows, strips, tap };
}

test('solves a Sumstrip @phone', async ({ page }) => {
  const { game, cells, size, nums, rows, strips, tap, status, button, drag, errors } =
    await open(page);
  await expect(status).toContainText('one strip of numbers');
  await expect(button('Check')).toBeDisabled();

  await cells.nth(0).click();
  await expect(status).toContainText('other end');
  await cells.nth(size - 1).click();
  const whole = nums.slice(0, size).reduce((a, b) => a + b, 0);
  await expect(status).toContainText(`adds up to ${whole}, and its row needs ${rows[0]}`);
  await button('Undo').click();
  await button('Undo').click();
  await expect(cells.nth(0)).not.toHaveAccessibleName(/kept/);

  await drag(0, size - 1);
  await expect(cells.nth(size - 1)).toHaveAccessibleName(/kept/);
  await button('Check').click();
  await expect(status).toHaveText('1 strip is wrong.');
  await button('Hint').click();
  await expect(cells.nth(strips[0][0])).toHaveAccessibleName(/kept$/);

  for (const [a, b] of strips.slice(1)) {
    if (a === b) await tap([a, b]);
    else await drag(a, b);
  }
  await expect(page.getByText('Solved medium Sumstrip with 2 hints')).toBeVisible();
  await expect(game.getByRole('img', { name: 'Strips: 5 of 5' })).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(16);
  expect(errors).toEqual([]);
});

test('plays Sumstrip by keyboard', async ({ page }) => {
  const { cells } = await open(page);
  await cells.nth(0).focus();
  await page.keyboard.press('Enter');
  await expect(cells.nth(0)).toHaveAccessibleName(/kept/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(cells.nth(1)).toHaveAccessibleName(/kept/);
  await page.keyboard.press('Backspace');
  await expect(cells.nth(0)).not.toHaveAccessibleName(/kept/);
  await page.keyboard.press('u');
  await expect(cells.nth(1)).toHaveAccessibleName(/kept/);
  await cells.nth(1).click({ button: 'right' });
  await expect(cells.nth(1)).not.toHaveAccessibleName(/kept/);
});

test('ranks a daily Sumstrip', async ({ page }) => {
  await signIn(page.request, unique('ss'));
  const { strips, tap } = await open(page, 'daily');
  for (const s of strips) await tap(s);
  await ranked(page);
});
