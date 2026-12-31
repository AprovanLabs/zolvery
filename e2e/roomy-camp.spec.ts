import { expect, type Page, test } from '@playwright/test';
import { search, shapeOf, tentsOf } from '../games/roomy-camp/camp';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'roomy-camp', 'Campsite', mode);
  const size = Math.sqrt(o.labels.length);
  const trees = o.labels.flatMap((l, i) => (l.endsWith('tree') ? [i] : []));
  const count = async (side: string) =>
    (await o.game.locator(`[data-side="${side}"] .z-clue`).allTextContents()).map(Number);
  const camp = { size, trees, rows: await count('left'), cols: await count('top') };
  const solution = search(camp).list[0];
  const tents = tentsOf(solution);
  const tent = async (i: number) => {
    const cell = o.cells.nth(i);
    if (!/crossed out|ruled out/.test((await cell.getAttribute('aria-label'))!)) await cell.click();
    await cell.click();
  };
  const free = o.labels.flatMap((_, i) => (trees.includes(i) ? [] : [i]));
  return { ...o, size, trees, solution, tents, tent, free, g: shapeOf(size) };
}

test('solves a Roomy Camp @phone', async ({ page }) => {
  const o = await open(page);
  const { game, cells, solution, tents, tent, free, g, status, button, drag, errors } = o;
  await expect(status).toContainText('Tents never touch');
  await expect(button('Check')).toBeDisabled();

  const from = free.find((i) => g.col(i) < 6 && free.includes(i + 1) && free.includes(i + 2))!;
  await drag(from, from + 2);
  await expect(cells.nth(from + 2)).toHaveAccessibleName(/crossed out/);
  await expect(cells.nth(from + 1)).toHaveAccessibleName(/crossed out/);
  await button('Undo').click();
  await expect(cells.nth(from)).toHaveAccessibleName(/empty/);

  await tent(from);
  await tent(from + 1);
  await expect(status).toContainText('Tents may not touch');
  await expect(cells.nth(from + 1)).toHaveAccessibleName(/clashes/);
  await button('Clear').click();
  await expect(cells.nth(from)).toHaveAccessibleName(/empty/);

  const off = free.find((i) => !solution[i])!;
  await tent(off);
  await button('Check').click();
  await expect(status).toHaveText('1 mark is wrong.');
  await button('Hint').click();
  await expect(cells.nth(off)).toHaveAccessibleName(/crossed out/);

  for (const i of tents) await tent(i);
  await expect(page.getByText('Solved medium Roomy Camp with 2 hints')).toBeVisible();
  await expect(
    game.getByRole('img', { name: `Tents: ${tents.length} of ${tents.length}` }),
  ).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(36);
  expect(errors).toEqual([]);
});

test('plays Roomy Camp by keyboard and right click', async ({ page }) => {
  const { game, cells, tents, trees, free, g, status } = await open(page);
  await game.getByRole('switch', { name: 'Cross out around tents' }).click();
  await cells.nth(trees[0]).click();
  await expect(status).toContainText('holds a tree');
  const from = free.find((i) => g.col(i) < 6 && free.includes(i + 1) && free.includes(i + 2))!;
  await cells.nth(from).focus();
  await page.keyboard.press('x');
  await expect(cells.nth(from)).toHaveAccessibleName(/crossed out/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('t');
  await expect(cells.nth(from + 1)).toHaveAccessibleName(/, tent/);
  await expect(cells.nth(from + 2)).toHaveAccessibleName(/empty/);
  await page.keyboard.press('u');
  await expect(cells.nth(from + 1)).toHaveAccessibleName(/empty/);
  await cells.nth(tents[3]).click({ button: 'right' });
  await expect(cells.nth(tents[3])).toHaveAccessibleName(/tent$/);
});

test('ranks a daily Roomy Camp', async ({ page }) => {
  await signIn(page.request, unique('rc'));
  const { tents, tent } = await open(page, 'daily');
  for (const i of tents) await tent(i);
  await ranked(page);
});
