import { expect, type Page, test } from '@playwright/test';
import { find } from '../games/star-battle/stars';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

async function open(page: Page, mode = 'local') {
  const o = await openSheet(page, 'star-battle', 'Star Battle grid', mode);
  const size = Math.sqrt(o.labels.length);
  const regions = o.labels.map((l) => Number(l.match(/region (\d+)/)![1]) - 1);
  const solution = find({ size, regions }).list[0];
  const stars = solution.flatMap((v, i) => (v ? [i] : []));
  const star = async (i: number) => {
    const cell = o.cells.nth(i);
    if (!/crossed out|ruled out/.test((await cell.getAttribute('aria-label'))!)) await cell.click();
    await cell.click();
  };
  return { ...o, size, solution, stars, star };
}

test('solves a Star Battle @phone', async ({ page }) => {
  const { game, cells, solution, stars, star, status, button, drag, errors } = await open(page);
  await expect(status).toContainText('Stars never touch');
  await expect(button('Check')).toBeDisabled();

  await drag(0, 3);
  await expect(cells.nth(3)).toHaveAccessibleName(/crossed out/);
  await expect(cells.nth(1)).toHaveAccessibleName(/crossed out/);
  await button('Undo').click();
  await expect(cells.nth(0)).toHaveAccessibleName(/empty/);

  // Two stars side by side clash.
  await star(0);
  await star(1);
  await expect(status).toContainText('Two stars share a row');
  await expect(cells.nth(1)).toHaveAccessibleName(/clashes/);
  await button('Clear').click();
  await expect(cells.nth(0)).toHaveAccessibleName(/empty/);

  const off = solution.indexOf(0);
  await star(off);
  await button('Check').click();
  await expect(status).toHaveText('1 mark is wrong.');
  await button('Hint').click();
  await expect(cells.nth(off)).toHaveAccessibleName(/crossed out/);

  for (const i of stars) await star(i);
  await expect(page.getByText('Solved medium Star Battle with 2 hints')).toBeVisible();
  await expect(game.getByRole('img', { name: 'Stars: 8 of 8' })).toBeVisible();
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(36);
  expect(errors).toEqual([]);
});

test('plays Star Battle by keyboard and right click', async ({ page }) => {
  const { game, cells, stars } = await open(page);
  await game.getByRole('switch', { name: 'Cross out around stars' }).click();
  await cells.nth(0).focus();
  await page.keyboard.press('x');
  await expect(cells.nth(0)).toHaveAccessibleName(/crossed out/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('s');
  await expect(cells.nth(1)).toHaveAccessibleName(/star$/);
  await expect(cells.nth(2)).toHaveAccessibleName(/empty/);
  await page.keyboard.press('u');
  await expect(cells.nth(1)).toHaveAccessibleName(/empty/);
  await cells.nth(stars[3]).click({ button: 'right' });
  await expect(cells.nth(stars[3])).toHaveAccessibleName(/star$/);
});

test('ranks a daily Star Battle', async ({ page }) => {
  await signIn(page.request, unique('sb'));
  const { stars, star, status, button } = await open(page, 'daily');
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  for (const i of stars) await star(i);
  await ranked(page);
});
