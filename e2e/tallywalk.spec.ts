import { expect, type Page, test } from '@playwright/test';
import { picked, search } from '../games/tallywalk/trail';
import { reconfigure, signIn, unique } from './people';
import { openSheet, ranked } from './sheet';

const NAMES: Record<string, string> = {
  start: 'S',
  home: 'H',
  mushroom: '*',
  tree: '#',
  open: '.',
};

async function open(page: Page, mode = 'local') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const sheet = await openSheet(page, 'tallywalk', 'Woods', mode);
  expect(sheet.labels).toHaveLength(36);
  const map = sheet.labels
    .map((l) => {
      const what = l.split(', ')[2];
      return NAMES[what] ?? what.replace('number ', '');
    })
    .join('');
  const path = [map.indexOf('S'), ...search(map).list[0]];
  const walked = async (n: number) => {
    await expect(sheet.cells.nth(path[n - 1])).toHaveAccessibleName(new RegExp(`step ${n}$`));
    await expect(sheet.cells.nth(path[n])).not.toHaveAccessibleName(/step/);
    const held = picked(map, path.slice(0, n));
    await expect(sheet.game.getByRole('img', { name: `Mushrooms: ${held} of 7` })).toBeVisible();
  };
  const arrow = (a: number, b: number) =>
    b === a + 1 ? 'ArrowRight' : b === a - 1 ? 'ArrowLeft' : b > a ? 'ArrowDown' : 'ArrowUp';
  const finish = async () => {
    await sheet.cells.nth(path[1]).click();
    for (let k = 2; k < path.length; k++) {
      await page.keyboard.press(arrow(path[k - 1], path[k]));
    }
  };
  return { ...sheet, map, path, walked, arrow, finish };
}

test('walks, undoes, and solves Tallywalk @phone', async ({ page }) => {
  const { cells, map, path, walked, finish, errors, status, button } = await open(page);
  await expect(status).toContainText('from the flag');
  await expect(button('Undo')).toBeDisabled();

  await cells.nth(map.indexOf('#')).click();
  await expect(status).toContainText('A tree is in the way');

  await cells.nth(path[1]).click();
  await cells.nth(path[2]).click();
  await walked(3);
  await button('Undo').click();
  await walked(2);
  await cells.nth(path[0]).click();
  await walked(1);

  await button('Hint').click();
  await expect(cells.nth(path[3])).toHaveAccessibleName(/step 4/);
  await button('Clear').click();
  await walked(1);

  await finish();
  await expect(page.getByText('Solved medium Tallywalk with 1 hint')).toBeVisible();
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status).toContainText('from the flag');
  expect(errors).toEqual([]);
});

test('draws Tallywalk by dragging and by keyboard', async ({ page }) => {
  const { cells, path, walked, arrow, drag, errors } = await open(page);
  await drag(path[0], path[1]);
  await walked(2);
  await drag(path[1], path[2]);
  await walked(3);
  await drag(path[2], path[1]);
  await walked(2);
  await page.keyboard.press(arrow(path[1], path[2]));
  await walked(3);
  await page.keyboard.press('Backspace');
  await walked(2);
  await reconfigure(page, 'Difficulty', 'easy');
  await expect(cells).toHaveCount(25);
  expect(errors).toEqual([]);
});

test('ranks a daily Tallywalk', async ({ page }) => {
  await signIn(page.request, unique('tw'));
  const { game, button, finish, status } = await open(page, 'daily');
  await expect(game.getByText('Today')).toBeVisible();
  await button('Hint').click();
  await expect(status).toContainText('leaderboard');
  await button('Cancel').click();
  await finish();
  await ranked(page);
});
